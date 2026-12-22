package com.tailuge.billiards.cn;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 游戏内容热更新（v1.15.0）——「不用每次自己下载安装包」。
 *
 * 背景：APK 是 WebView 壳 + assets/dist 静态资源。以前每次改一行 JS 都要重新
 * 出一个 30MB 的包、用户下载、覆盖安装，代价极高。而实际上 95% 的版本只动了
 * index.js / *.html / css（几百 KB），models 那 40MB 一个字节都没变。
 *
 * 做法：APK 启动时向内容服务器要一份 update.json（含每个文件的 SHA-1），
 * 只下载与本地不同文件，校验通过后落到私有目录，下次启动优先加载它。
 * 用户装一次 v1.15.0，此后的更新全自动。
 *
 * 三条硬约束：
 *   1. **绝不阻塞启动**：检查与下载都在后台线程，任何异常只写日志；
 *   2. **绝不半新半旧**：文件先进 .tmp-<ver>，全部校验通过才 rename + 写 current；
 *   3. **离线仍可玩**：开关关闭或没有网络时，走 assets 内置版本，与旧行为一致。
 *
 * 服务器地址与分享码是本类的两个常量 {@link #UPDATE_URL} / {@link #SHARECODE}，
 * 换域名只改这两处。
 */
public class HotUpdater implements ApkInstaller.Host {

    /** 服务端清单地址（含分享码参数） */
    static final String UPDATE_URL = "https://a7b9dc0cd0da80587.app.workbuddy.host/update.json";
    static final String SHARECODE = "I67DJCFW6E";

    /** 自动更新开关（默认开）；关闭后进程内不再发出任何网络请求 */
    static final String PREF = "ota_prefs";
    static final String K_AUTO = "auto_update";
    static final String K_LAST = "last_check_at";
    /** 用户点过「跳过此版本」的版本号：同版本不再在启动时追问（手动检查仍会问） */
    static final String K_SKIP = "skip_version";
    /**
     * v1.23.5：上次运行时看到的安装包版本。
     * 覆盖安装不会清 files/ 目录，旧的热更新内容层还留在 files/ota 里，
     * current 指针也停在旧版本号 —— 于是系统里应用版本是 1.23.4，
     * App 内「当前版本」却还是 1.23.3。启动时比对这里，变了就清空内容层。
     */
    static final String K_SHELL = "shell_version_seen";

    /** 自动检查的最小间隔：10 分钟（避免反复重启时刷请求） */
    private static final long CHECK_INTERVAL_MS = 10L * 60L * 1000L;

    /** v2.4.4：渲染进程连续退出的判定窗口（60 秒内同一版本连续退出 2 次才回退） */
    private static final long RENDER_GONE_CHAIN_MS = 60L * 1000L;
    static final String K_RENDER_VER = "render_gone_ver";
    static final String K_RENDER_AT = "render_gone_at";
    static final String K_RENDER_N = "render_gone_n";

    private final Activity act;
    private final WebView webView;
    private final File otaRoot;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** v1.23.2：需要重装 APK 时的应用内下载 / 系统安装（不再跳浏览器） */
    private final ApkInstaller apk;
    /** 对局中发现的壳升级需求，回到主菜单再弹 */
    private volatile OtaCore.Manifest pendingShell;

    private volatile boolean busy;
    private volatile String state = "idle";
    private volatile String latest = "";
    private volatile String message = "";

    /** 内置基线清单缓存 */
    private volatile OtaCore.Manifest baseManifest;
    /** 当前生效清单缓存（随 current 变化而失效） */
    private volatile String cachedVersion = "";
    private volatile OtaCore.Manifest cachedManifest;
    /** current 指针缓存：每次资源请求都会问一次，不能每次都读盘 */
    private volatile String currentCache;

    /**
     * v1.15.5：对局中不弹模态框。自动检查发现新版本时若用户正在打球，
     * 先把「待询问」挂在这里，回到主菜单（menu.html）再弹。
     */
    private volatile OtaCore.Manifest pendingRemote;
    private volatile Map<String, OtaCore.Entry> pendingLocal;
    private volatile OtaCore.Plan pendingPlan;

    /**
     * v1.18.3：手动检查不丢失。
     * 旧实现里手动检查若撞上 busy 会直接 return（只 toast），以及 showAskDialog
     * 开头有 `if (busy) return;` 与 runCheck 线程 finally 的 busy=false 竞态——
     * ui.post 的弹窗任务若先于 busy 清零执行，弹窗就被静默吞掉（偶发不弹窗）。
     * 现在：busy 期间点手动检查记住意图，待本次检查收尾后补跑一次，保证必达。
     */
    private volatile boolean pendingManualCheck;

    public HotUpdater(Activity act, WebView webView) {
        this.act = act;
        this.webView = webView;
        this.otaRoot = new File(act.getFilesDir(), "ota");
        this.apk = new ApkInstaller(act);
        this.apk.setHost(this);
        // v1.23.5：换包后旧内容层作废，回到新安装包的内置基线
        resetContentIfShellChanged(act);
    }

    // ---------------------------------------------------------------- 对外入口

    /** 启动后延迟调用：不阻塞首屏，2 秒后再联网 */
    public void startDeferred() {
        ui.postDelayed(new Runnable() {
            @Override
            public void run() {
                check(false);
            }
        }, 2000);
    }

    /**
     * 检查更新。
     *
     * @param manual true = 用户点了「检查更新」，无论结果都要给提示；
     *               false = 启动自动检查，静默，只有真的下完了才提示。
     */
    public void check(final boolean manual) {
        if (busy) {
            if (manual) {
                // v1.18.3：不丢用户意图。记住待补跑，等当前检查 finally 收尾后再触发。
                pendingManualCheck = true;
                toast("正在检查更新，请稍候…");
            }
            return;
        }
        if (!manual) {
            if (!autoEnabled()) return;
            long last = prefs().getLong(K_LAST, 0L);
            if (last > 0 && System.currentTimeMillis() - last < CHECK_INTERVAL_MS) return;
        }
        busy = true;
        state = "checking";
        message = manual ? "正在检查更新…" : "";
        if (manual) toast("正在检查更新…");

        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    runCheck(manual);
                } catch (Throwable e) {
                    state = "error";
                    message = e.getClass().getSimpleName() + ": " + e.getMessage();
                    log("检查失败 " + message);
                    if (manual) toast("检查失败：" + shortMsg(e));
                } finally {
                    prefs().edit().putLong(K_LAST, System.currentTimeMillis()).apply();
                    // 成功时 busy 由下载流程自己管；这里统一收尾，保证不会卡住
                    busy = false;
                    // v1.18.3：busy 期间用户点过「检查更新」，补跑一次确保结果必达。
                    // 只在纯检查线程里补（此时没有下载在进行），避免与 startDownload 的 busy 冲突。
                    if (pendingManualCheck) {
                        pendingManualCheck = false;
                        check(true);
                    }
                }
            }
        }, "ota-check");
        t.setDaemon(true);
        t.start();
    }

    /** 手动检查（JS 调用） */
    @JavascriptInterface
    public void checkNow() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                check(true);
            }
        });
    }

    /** 重新加载页面（让新的 current 生效） */
    @JavascriptInterface
    public void restart() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    webView.clearCache(false);
                    webView.reload();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** 回滚到内置版本（设置页「恢复内置版本」用） */
    @JavascriptInterface
    public void resetToBuiltin() {
        OtaCore.rollback(otaRoot);
        cachedVersion = "";
        cachedManifest = null;
        currentCache = null;
        state = "idle";
        message = "已恢复内置版本";
        ui.post(new Runnable() {
            @Override
            public void run() {
                toast("已恢复内置版本，正在重启…");
                try {
                    webView.reload();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** 当前生效版本号 */
    @JavascriptInterface
    public String version() {
        return effectiveVersion();
    }

    /** 自动更新开关 */
    @JavascriptInterface
    public boolean autoUpdate() {
        return autoEnabled();
    }

    @JavascriptInterface
    public void setAutoUpdate(final boolean on) {
        prefs().edit().putBoolean(K_AUTO, on).apply();
    }

    /**
     * v1.18.0：JS 侧在加载/切换主题时上报当前主题，供原生 AlertDialog 按同一套
     * 色板上色，避免系统默认白底弹窗与游戏主题割裂。
     * v1.23.11：主题扩到五套（ivory / mist / felt / abyss / midnight），
     * 白名单在 ThemedDialog.saveTheme 里统一维护。
     */
    @JavascriptInterface
    public void setTheme(String theme) {
        ThemedDialog.saveTheme(act, theme);
    }

    /** 状态 JSON，供设置页展示 */
    @JavascriptInterface
    public String status() {
        StringBuilder sb = new StringBuilder("{");
        sb.append("\"installed\":\"").append(esc(effectiveVersion())).append("\",");
        sb.append("\"base\":\"").append(esc(baseVersion())).append("\",");
        sb.append("\"latest\":\"").append(esc(latest)).append("\",");
        sb.append("\"state\":\"").append(esc(state)).append("\",");
        sb.append("\"message\":\"").append(esc(message)).append("\",");
        sb.append("\"apkPending\":").append(apk.hasPending()).append(",");
        sb.append("\"apkPendingVersion\":\"").append(esc(apk.pendingVersion())).append("\",");
        sb.append("\"apkPendingName\":\"").append(esc(apk.pendingName())).append("\",");
        sb.append("\"apkPendingSize\":").append(apk.pendingSize()).append("}");
        return sb.toString();
    }

    /**
     * v1.23.2：安装已下载的新版安装包（设置页「立即安装」调用）。
     * 校验通过后调起系统安装器；安装成功会自动删除 APK。
     */
    @JavascriptInterface
    public boolean installPendingApk() {
        return apk.installPending();
    }

    @Override
    public void apkState(String s, String msg) {
        state = s;
        message = msg;
    }

    @Override
    public void apkToast(String msg) {
        toast(msg);
    }

    /** v1.23.2：Activity 回到前台时清理已装成功的包 / 继续被授权页打断的安装 */
    public void onResume() {
        try {
            // v1.23.5：从系统安装器装完直接返回（进程没重启）时，同样要作废旧内容层，
            // 并让 WebView 重新取页面，否则界面还停在旧版本的资源上。
            if (resetContentIfShellChanged(act)) {
                currentCache = null;
                cachedVersion = "";
                cachedManifest = null;
                webView.reload();
            }
            apk.onResume();
            // 从系统安装器返回（用户点了取消 / 安装失败）时，状态还停在
            // apk-installing，会把设置页的「立即安装」按钮一直置灰。
            // 只要包还在，就退回 apk-ready，允许随时重装。
            if (apk.hasPending() && "apk-installing".equals(state)) {
                state = "apk-ready";
                message = "安装包已下载，可重新安装";
            }
        } catch (Throwable ignored) {
        }
    }

    // ---------------------------------------------------------------- 资源加载

    /** serveAsset 的返回值：命中 / 被删除 / 未命中 */
    public static final class Hit {
        public final InputStream stream;
        public final boolean blocked;

        Hit(InputStream s, boolean blocked) {
            this.stream = s;
            this.blocked = blocked;
        }
    }

    /**
     * 尝试从 OTA 目录取文件。
     *
     * @return stream 非空 = 命中；blocked = 该版本显式删除了此文件（应当 404）；
     *         两者皆否 = 没有覆盖，调用方回退到 assets。
     */
    public Hit open(String path) {
        String cur = current();
        if (cur.length() == 0) return new Hit(null, false);

        OtaCore.Manifest m = currentManifest(cur);
        if (m != null && m.deleted.contains(path)) {
            return new Hit(null, true);
        }
        File f = new File(new File(otaRoot, cur), path);
        if (f.isFile() && f.length() > 0) {
            try {
                return new Hit(new FileInputStream(f), false);
            } catch (Throwable ignored) {
                // 文件被占用 / 权限异常：当没更新过，回退 assets，绝不白屏
            }
        }
        return new Hit(null, false);
    }

    /**
     * v2.4.4：渲染进程退出（被系统回收 / 崩溃）时调用。
     *
     * 旧实现（onRenderCrash）一见回调就 rollback 删光 OTA 目录 —— 一次内存吃紧
     * 就会把用户下载好的全部更新清空，重开直接掉回装机版本。
     * 现在：首次退出（或距上次超过 60 秒）只保留当前版本、由宿主重启页面；
     * 同一版本 60 秒内连续第 2 次退出，才判定该版本异常、回退内置并跳过它，
     * 避免「启动即崩」的死循环。
     *
     * @return true 表示本次已回退到内置版本
     */
    public boolean handleRenderProcessGone(boolean didCrash) {
        try {
            String cur = effectiveVersion();
            String builtin = baseVersion();
            long now = System.currentTimeMillis();
            SharedPreferences p = prefs();
            boolean chained = now - p.getLong(K_RENDER_AT, 0L) < RENDER_GONE_CHAIN_MS
                && cur.equals(p.getString(K_RENDER_VER, ""));
            int n = chained ? p.getInt(K_RENDER_N, 0) + 1 : 1;
            p.edit()
                .putString(K_RENDER_VER, cur)
                .putLong(K_RENDER_AT, now)
                .putInt(K_RENDER_N, n)
                .apply();

            if (n >= 2 && !cur.equals(builtin)) {
                log("渲染进程 60 秒内连续退出 " + n + " 次（version=" + cur
                    + ", crash=" + didCrash + "），判定该版本异常并回退内置版本");
                OtaCore.rollback(otaRoot);
                cachedVersion = "";
                cachedManifest = null;
                currentCache = null;
                // 记住跳过坏版本，避免自动检查立刻把它装回来再次崩溃
                p.edit()
                    .putString(K_SKIP, cur)
                    .putString(K_RENDER_VER, "")
                    .putInt(K_RENDER_N, 0)
                    .apply();
                state = "rolled-back";
                message = "该更新版本渲染异常，已自动回退到内置版本";
                return true;
            }
            log("渲染进程退出（version=" + cur + ", crash=" + didCrash
                + "，连续 " + n + " 次），保留当前版本并重启页面");
            return false;
        } catch (Throwable t) {
            log("处理渲染进程退出异常：" + t);
            return false;
        }
    }

    // ---------------------------------------------------------------- 内部实现

    /** v2.1.6：强制拉取最新清单（每次请求带新的时间戳 + no-cache 头，避免旧清单/缓存） */
    private OtaCore.Manifest fetchRemoteManifest() throws Exception {
        String json = OtaCore.httpGetString(
                OtaCore.withQuery(UPDATE_URL, SHARECODE, String.valueOf(System.currentTimeMillis())),
                8000, 15000);
        OtaCore.Manifest m = OtaCore.parseManifest(json);
        if (!m.valid()) throw new Exception("清单内容无效（缺 version 或 files）");
        return m;
    }

    private void runCheck(boolean manual) throws Exception {
        OtaCore.Manifest remote = fetchRemoteManifest();

        latest = remote.version;
        String cur = effectiveVersion();

        // ---- 本地完整性自检（v1.17.9 自愈核心）----
        // 版本比较之前先核对磁盘真实文件。旧实现只看清单声明，导致
        // 「清单指针推进了但覆盖文件没落全」的设备永远卡在旧界面且判为「已是最新」。
        // 一旦检测到坏状态，把声明版本当作修复目标重下损坏文件；即使版本号不比
        // 服务端低，也必须先自愈，否则坏状态没有任何出口。
        LocalIntegrity integrity = inspectLocal();
        if (!integrity.healthy) {
            log("本地完整性自检：发现 " + integrity.broken.size() + " 个文件缺失/损坏，启动自愈重下");
            Map<String, OtaCore.Entry> real = integrity.effective;
            OtaCore.Plan heal = OtaCore.plan(remote, real);
            if (!heal.isEmpty()) {
                state = "healing";
                message = "正在修复更新完整性（" + heal.need.size() + " 个文件）";
                doApply(false);
                return;
            }
            // 极端情况：服务端清单也拿不到修复（例如版本回退），退回内置版本兜底
            log("自愈清单无可用修复项，回退内置版本");
            resetToBuiltin();
            return;
        }

        if (OtaCore.compareVersion(remote.version, cur) <= 0) {
            state = "uptodate";
            message = "已是最新版本 v" + cur;
            log("已是最新：本地 " + cur + "，服务端 " + remote.version);
            if (manual) toast("已是最新版本 v" + cur);
            return;
        }

        // 壳版本要求：只有 Java 侧逻辑变更（比如新增了某个原生能力）才需要重装 APK
        if (remote.minShell.length() > 0
                && OtaCore.compareVersion(remote.minShell, shellVersion()) > 0) {
            state = "need-shell";
            message = "新版本需要先安装新版安装包";
            log("需要壳升级：minShell=" + remote.minShell + "，当前=" + shellVersion());
            promptShell(remote);
            return;
        }
        Map<String, OtaCore.Entry> local = localHashes();
        OtaCore.Plan plan = OtaCore.plan(remote, local);

        if (plan.isEmpty()) {
            // 版本号变了但内容一致（例如只改了文案清单）：直接把指针指过去
            OtaCore.apply(remote, local, otaRoot, null, logger());
            state = "ready";
            message = "内容与本地一致，已标记为 v" + remote.version;
            if (manual) toast("已是最新内容 v" + remote.version);
            return;
        }

        // v1.15.5：不再按体积静默下载 —— 任何新版本都必须先得到用户同意。
        // 用户对某个版本点过「跳过此版本」，启动时就不再追问（手动检查仍会问）。
        if (!manual && remote.version.equals(prefs().getString(K_SKIP, ""))) {
            state = "skipped";
            message = "已跳过 v" + remote.version + "（可在设置里手动检查）";
            log("用户已跳过 v" + remote.version);
            return;
        }

        state = "ask";
        message = "发现新版本 v" + remote.version + "（" + OtaCore.human(plan.bytes) + "）";
        askThenDownload(remote, local, plan, manual);
    }

    private void doApply(final boolean manual) throws Exception {
        // v2.1.6：每次尝试都重新拉最新清单 + 按本地真实文件重算差量；下载遇到
        // size/sha1 不匹配（发布切换窗口里「旧清单 + 新文件」）时自动重试跟随，
        // 不再直接失败报「size header mismatch」。
        OtaCore.ApplyResult res = OtaCore.applyResilient(
                new OtaCore.ManifestSource() {
                    @Override
                    public OtaCore.Manifest fetch() throws IOException {
                        try {
                            return fetchRemoteManifest();
                        } catch (IOException e) {
                            throw e;
                        } catch (Exception e) {
                            String msg = e.getMessage();
                            throw new IOException(msg == null || msg.length() == 0 ? e.toString() : msg);
                        }
                    }
                },
                new OtaCore.LocalSource() {
                    @Override
                    public Map<String, OtaCore.Entry> local() {
                        return localHashes();
                    }
                },
                otaRoot, null, logger(), 5);
        latest = res.version;
        // 只保留当前版本，其余（含上次残留的 .tmp）清掉；回滚走 resetToBuiltin
        OtaCore.prune(otaRoot, res.version, null);
        cachedVersion = "";
        cachedManifest = null;
        currentCache = null;
        state = "ready";
        if (res.uptodate) {
            message = "内容与本地一致，已标记为 v" + res.version;
        } else {
            message = "已更新到 v" + res.version + "（" + OtaCore.human(res.bytes) + "），重启后生效";
        }
        log(message);
        onUpdated(res.version, res.bytes, manual);
    }

    private void onUpdated(final String ver, final long bytes, final boolean manual) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                String tip = "已更新到 v" + ver + "（" + OtaCore.human(bytes) + "）";
                String url = null;
                try {
                    url = webView.getUrl();
                } catch (Throwable ignored) {
                }
                boolean inMenu = url != null && url.contains("menu.html");
                if (inMenu) {
                    try {
                        ThemedDialog.build(act)
                                .title("游戏已更新")
                                .message(tip)
                                .positive("立即重启", new DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(DialogInterface d, int w) {
                                        d.dismiss();
                                        try {
                                            webView.reload();
                                        } catch (Throwable ignored) {
                                        }
                                    }
                                })
                                .negative("稍后", new DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(DialogInterface d, int w) {
                                        d.dismiss();
                                    }
                                })
                                .show();
                    } catch (Throwable ignored) {
                        toast(tip + "，下次启动生效");
                    }
                } else {
                    // 对局中不打断，只给一条轻提示
                    toast(tip + "，下次启动生效");
                }
            }
        });
    }

    /**
     * v1.15.5：发现新版本先征求用户同意，绝不默认下载。
     *
     * 对局中（play.html）不弹模态框打断 —— 自动检查一律挂起，等回到主菜单
     * 由 {@link #onMenuShown()} 再问。手动检查是用户主动点的，就地询问。
     */
    private void askThenDownload(final OtaCore.Manifest remote,
                                 final Map<String, OtaCore.Entry> local,
                                 final OtaCore.Plan plan, final boolean manual) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (!manual && !isInMenu()) {
                    pendingRemote = remote;
                    pendingLocal = local;
                    pendingPlan = plan;
                    state = "pending";
                    message = "发现新版本 v" + remote.version + "，回到主菜单后询问";
                    log("对局中，更新询问已挂起：" + remote.version);
                    return;
                }
                showAskDialog(remote, local, plan);
            }
        });
    }

    /**
     * v1.23.21：更新弹窗统一正文——只显示「版本号 / 发布时间 / 简要更新内容」，
     * 不再堆技术细节（体积、文件数、后台下载机制等），让弹窗尽量小。
     *
     * @param remote 远端清单（提供版本、日期、简介）
     * @param extra  可选补充行（如壳升级的操作提示），空则不加
     */
    private static String updateMessage(OtaCore.Manifest remote, String extra) {
        String date = remote.releaseDate;
        if (date == null || date.length() == 0) {
            String g = remote.generated;
            date = (g != null && g.length() >= 10) ? g.substring(0, 10) : "";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("新版本 v").append(remote.version);
        if (date.length() > 0) sb.append("\n发布时间：").append(date);
        String notes = remote.notes;
        if (notes != null && notes.length() > 0) {
            sb.append("\n\n更新内容：\n").append(notes);
        }
        if (extra != null && extra.length() > 0) sb.append("\n\n").append(extra);
        return sb.toString();
    }

    /** 回到主菜单时调用：把对局期间挂起的更新询问补上 */
    public void onMenuShown() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                OtaCore.Manifest shell = pendingShell;
                if (shell != null) {
                    pendingShell = null;
                    showShellDialog(shell);
                    return;
                }
                OtaCore.Manifest r = pendingRemote;
                OtaCore.Plan p = pendingPlan;
                Map<String, OtaCore.Entry> l = pendingLocal;
                if (r == null || p == null) return;
                pendingRemote = null;
                pendingPlan = null;
                pendingLocal = null;
                if (OtaCore.compareVersion(r.version, effectiveVersion()) <= 0) return;
                // v1.23.33：不直接弹挂起时的旧清单/旧 plan —— 从挂起到回到主菜单期间
                // 服务端可能又发了新版，旧 plan 的 size 会与服务器文件对不上。
                // 丢弃挂起结果，重新跑一次完整检查，让弹窗版本、plan、下载统一到最新版。
                check(true);
            }
        });
    }

    private void showAskDialog(final OtaCore.Manifest remote,
                               final Map<String, OtaCore.Entry> local,
                               final OtaCore.Plan plan) {
        // v1.18.3：删掉旧版 `if (busy) return;`。
        // 弹窗经 ui.post 异步显示，而 busy 的检查线程此时仍在 runCheck 中，
        // busy=true 尚未清零；主线程若先执行到这里就会静默丢弃弹窗（偶发不弹窗）。
        // 走到这里说明已决定询问用户，必须弹；busy 只用于防止并发检查，不拦弹窗。
        state = "ask";
        message = "发现新版本 v" + remote.version + "（" + OtaCore.human(plan.bytes) + "）";
        try {
            // v1.23.21：弹窗只保留版本号 / 发布时间 / 简要更新内容。
            // 体积、文件数、后台下载机制等说明一律移除，正文短、弹窗小。
            ThemedDialog.build(act)
                    .title("发现新版本")
                    .message(updateMessage(remote, null))
                    .positive("立即更新", new DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(DialogInterface d, int w) {
                            d.dismiss();
                            startDownload(remote, local, plan);
                        }
                    })
                    .negative("以后再说", new DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(DialogInterface d, int w) {
                            d.dismiss();
                            state = "idle";
                            message = "已推迟 v" + remote.version + "，下次启动再询问";
                        }
                    })
                    .neutral("跳过此版本", new DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(DialogInterface d, int w) {
                            d.dismiss();
                            prefs().edit().putString(K_SKIP, remote.version).apply();
                            state = "skipped";
                            message = "已跳过 v" + remote.version + "，可在设置里手动检查";
                        }
                    })
                    .show();
        } catch (Throwable t) {
            state = "idle";
            message = "新版本 v" + remote.version + " 可用（" + OtaCore.human(plan.bytes) + "）";
        }
    }

    /** 用户同意后才真正开始下载 */
    private void startDownload(final OtaCore.Manifest remote,
                               final Map<String, OtaCore.Entry> local,
                               final OtaCore.Plan plan) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    busy = true;
                    state = "downloading";
                    message = "正在下载更新…";
                    // v2.1.6：旧的「下载前复核」并入 doApply —— 每次尝试都会重新拉最新清单、
                    // 重建差量计划；下载校验不匹配（发布切换窗口「旧清单 + 新文件」）会自动
                    // 跟随最新清单重试，直到服务器文件与清单一致，不再直接报 size mismatch。
                    doApply(true);
                } catch (Throwable e) {
                    state = "error";
                    message = shortMsg(e);
                    log("下载失败 " + message);
                    toast("更新失败：" + message);
                } finally {
                    busy = false;
                }
            }
        }, "ota-download");
        t.setDaemon(true);
        t.start();
    }

    /** 当前是否停在主菜单（拿不到 URL 时按「是」处理，宁可问一句） */
    private boolean isInMenu() {
        try {
            String url = webView.getUrl();
            return url == null || url.contains("menu.html");
        } catch (Throwable e) {
            return true;
        }
    }

    /**
     * 壳版本落后：应用内下载新版 APK，直接调起系统安装器（v1.23.2）。
     *
     * 旧实现是「打开下载页」跳系统浏览器 —— 用户得自己等浏览器下完、再去通知栏
     * 或文件管理器找安装包，很多人卡在这一步。现在下载、校验、安装全部在应用内完成。
     *
     * 若之前已经下过同一版安装包（例如上次安装被取消），直接给「立即安装」，
     * 不再重复下载。
     */
    private void promptShell(final OtaCore.Manifest remote) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (!isInMenu()) {
                    // 对局中不打断；回到主菜单由 onMenuShown 补弹
                    pendingShell = remote;
                    state = "pending";
                    message = "需要安装新版安装包，回到主菜单后提示";
                    return;
                }
                showShellDialog(remote);
            }
        });
    }

    private void showShellDialog(final OtaCore.Manifest remote) {
        final String ver = remote.apkVersion != null && remote.apkVersion.length() > 0
                ? remote.apkVersion : remote.version;
        boolean ready = apk.hasPending()
                && OtaCore.compareVersion(apk.pendingVersion(), ver) >= 0;
        try {
            ThemedDialog.Builder b = ThemedDialog.build(act);
            if (ready) {
                b.title("安装包已下载")
                        .message(updateMessage(remote, "点「立即安装」完成更新（中断后可在设置里重装）。"))
                        .positive("立即安装", new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface d, int w) {
                                d.dismiss();
                                apk.installPending();
                            }
                        })
                        .negative("稍后", new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface d, int w) {
                                d.dismiss();
                                state = "apk-ready";
                                message = "安装包已下载，可在设置里安装";
                            }
                        });
            } else {
                b.title("需要更新安装包")
                        .message(updateMessage(remote, "本次需重装，之后更新会自动完成；点「下载并安装」即可。"))
                        .positive("下载并安装", new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface d, int w) {
                                d.dismiss();
                                apk.downloadAndInstall(remote);
                            }
                        })
                        .negative("稍后", new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface d, int w) {
                                d.dismiss();
                                state = "need-shell";
                                message = "新版本需要安装新版安装包，可稍后在设置里更新";
                            }
                        });
            }
            b.show();
        } catch (Throwable ignored) {
        }
    }

    private String effectiveVersion() {
        String cur = current();
        if (cur.length() > 0) return cur;
        return baseVersion();
    }

    /** 读 current 指针（带缓存；升级 / 回滚后置空重读） */
    private String current() {
        String c = currentCache;
        if (c == null) {
            c = OtaCore.currentVersion(otaRoot);
            currentCache = c;
        }
        return c;
    }

    private String baseVersion() {
        OtaCore.Manifest m = base();
        return m == null ? shellVersion() : m.version;
    }

    private String shellVersion() {
        try {
            return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Throwable t) {
            return "0.0.0";
        }
    }

    /**
     * v1.23.5：安装包被替换后，files/ota 里仍是上一版热更新的内容，
     * current 指针也指着旧版本号 —— 系统里显示 1.23.5，App 内「当前版本」却还是 1.23.3。
     *
     * 覆盖安装不会清应用私有目录，所以必须在启动时主动比对：
     * 壳版本变了就清空内容层，让新安装包自带的 assets 基线接管。
     * 旧版（1.23.4 及更早）没写过 K_SHELL，seen 为空时同样清理一次，
     * 这样从旧壳升上来的设备也能立刻对齐。
     *
     * @return true 表示这次确实清了内容层
     */
    static boolean resetContentIfShellChanged(Context c) {
        try {
            String cur = versionNameOf(c);
            if (cur.length() == 0) return false;
            SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            String seen = p.getString(K_SHELL, "");
            if (cur.equals(seen)) return false;
            p.edit().putString(K_SHELL, cur).apply();
            File root = new File(c.getFilesDir(), "ota");
            File[] kids = root.listFiles();
            if (kids == null) return false;
            for (File f : kids) deleteTree(f);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    private static String versionNameOf(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Throwable t) {
            return "";
        }
    }

    private static void deleteTree(File f) {
        try {
            File[] kids = f.isDirectory() ? f.listFiles() : null;
            if (kids != null) {
                for (File k : kids) deleteTree(k);
            }
            f.delete();
        } catch (Throwable ignored) {
        }
    }

    /** 内置基线清单（构建时写入 assets/dist/ota-base.json） */
    private OtaCore.Manifest base() {
        OtaCore.Manifest m = baseManifest;
        if (m != null) return m;
        InputStream in = null;
        try {
            in = act.getAssets().open("dist/" + OtaCore.BASE_MANIFEST);
            String json = readAll(in);
            m = OtaCore.parseManifest(json);
            baseManifest = m;
            return m;
        } catch (Throwable t) {
            log("内置基线缺失：" + t);
            return null;
        } finally {
            closeQuietly(in);
        }
    }

    private OtaCore.Manifest currentManifest(String cur) {
        if (cur.equals(cachedVersion) && cachedManifest != null) return cachedManifest;
        OtaCore.Manifest m = OtaCore.readManifest(otaRoot, cur);
        if (m == null) return null;
        cachedVersion = cur;
        cachedManifest = m;
        return m;
    }

    /** 本地完整性快照：按磁盘真实文件计算，而非盲信清单声明 */
    private static final class LocalIntegrity {
        final Map<String, OtaCore.Entry> effective;
        final java.util.List<String> broken;
        boolean healthy;
        LocalIntegrity(Map<String, OtaCore.Entry> effective, java.util.List<String> broken) {
            this.effective = effective;
            this.broken = broken;
            this.healthy = broken.isEmpty();
        }
    }

    /**
     * 按磁盘真实文件计算本地生效状态（v1.17.9 自愈核心）。
     * 有一个版本目录就用该版本清单 + ota 目录做真实校验；否则退回内置基线。
     */
    private LocalIntegrity inspectLocal() {
        String cur = current();
        if (cur.length() > 0) {
            OtaCore.Manifest m = currentManifest(cur);
            if (m != null && m.files.size() > 0) {
                OtaCore.LocalState st = OtaCore.inspect(
                        m, new File(otaRoot, cur), base());
                return new LocalIntegrity(st.effective, st.broken);
            }
        }
        OtaCore.Manifest b = base();
        if (b != null) {
            return new LocalIntegrity(new LinkedHashMap<String, OtaCore.Entry>(b.files),
                    new java.util.ArrayList<String>());
        }
        return new LocalIntegrity(new LinkedHashMap<String, OtaCore.Entry>(),
                new java.util.ArrayList<String>());
    }

    /** 当前生效状态的全量哈希表：优先当前 OTA 清单，否则内置基线 */
    private Map<String, OtaCore.Entry> localHashes() {
        return inspectLocal().effective;
    }

    private boolean autoEnabled() {
        return prefs().getBoolean(K_AUTO, true);
    }

    private SharedPreferences prefs() {
        return act.getSharedPreferences(PREF, Activity.MODE_PRIVATE);
    }

    private OtaCore.Log logger() {
        return new OtaCore.Log() {
            @Override
            public void line(String msg) {
                log(msg);
            }
        };
    }

    private void toast(final String msg) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Toast.makeText(act, msg, Toast.LENGTH_SHORT).show();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void log(String msg) {
        try {
            android.util.Log.d("BilliardsOTA", msg);
        } catch (Throwable ignored) {
        }
    }

    private static String shortMsg(Throwable t) {
        String s = t.getMessage();
        if (s == null || s.length() == 0) return t.getClass().getSimpleName();
        return s.length() > 120 ? s.substring(0, 120) : s;
    }

    private static String esc(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c < 0x20) sb.append(' ');
            else sb.append(c);
        }
        return sb.toString();
    }

    private static String readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int r;
        while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
        return new String(bo.toByteArray(), "UTF-8");
    }

    private static void closeQuietly(InputStream in) {
        if (in != null) {
            try { in.close(); } catch (Throwable ignored) {}
        }
    }
}
