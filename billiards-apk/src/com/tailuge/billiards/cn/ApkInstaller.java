package com.tailuge.billiards.cn;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import java.io.File;

/**
 * 安装包下载与系统安装（v1.23.2）。
 *
 * 背景：
 *   热更新只能替换 assets 里的网页资源。一旦某版改动了 Java 壳（新增原生能力），
 *   清单里的 minShell 就会把旧壳挡在内容更新之外。以前这种情况只能弹「打开下载页」，
 *   把用户丢给系统浏览器 —— 下载完还要自己找文件、点安装，链路长且容易失败。
 *
 * 现在的行为：
 *   1. 在应用内直接下载新版 APK 到私有目录 <filesDir>/ota/apk/；
 *   2. 下载完成后立刻用 content:// + 临时读授权调起系统安装器（不跳浏览器）；
 *   3. 安装成功（包版本 >= 待装版本）后删除 APK —— 进程内 onResume 与
 *      MY_PACKAGE_REPLACED 广播两条路径都会清理；
 *   4. 安装被取消 / 失败 / 进程被杀时 APK 保留，设置页「游戏更新」里会出现
 *      「立即安装」按钮，随时可重新调起安装，不需要重新下载。
 */
public class ApkInstaller {

    static final String PREF = "ota_prefs";
    static final String K_PATH = "pending_apk_path";
    static final String K_VER = "pending_apk_version";
    static final String K_SHA = "pending_apk_sha1";
    /** v2.4.6：优先用 SHA-256 校验安装包（旧记录无此字段时回退 SHA-1） */
    static final String K_SHA256 = "pending_apk_sha256";
    static final String K_NAME = "pending_apk_name";
    /** 已跳去「安装未知应用」授权页，回来后自动继续安装 */
    static final String K_WAIT = "pending_apk_wait_permission";

    private static final String MIME_APK = "application/vnd.android.package-archive";
    /** android.settings.MANAGE_UNKNOWN_APP_SOURCES（API 26 常量，编译期 SDK 太旧，用字面量） */
    private static final String ACTION_UNKNOWN_SOURCES = "android.settings.MANAGE_UNKNOWN_APP_SOURCES";

    /** 状态回传给 HotUpdater，用于设置页文案与状态 JSON */
    public interface Host {
        void apkState(String state, String message);

        void apkToast(String msg);
    }

    private final Activity act;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile Host host;

    private volatile boolean downloading;
    private volatile boolean installing;
    private volatile ThemedDialog.ProgressHandle progress;
    private volatile String progressVer = "";
    private volatile int lastPct = -1;

    public ApkInstaller(Activity act) {
        this.act = act;
    }

    public void setHost(Host h) {
        this.host = h;
    }

    // ------------------------------------------------------------ 对外查询

    /** 是否已有下载好、等待安装的 APK（文件不在则顺手清掉脏记录） */
    public boolean hasPending() {
        return pendingFile() != null;
    }

    public String pendingVersion() {
        return prefs().getString(K_VER, "");
    }

    public String pendingName() {
        return prefs().getString(K_NAME, "");
    }

    public long pendingSize() {
        File f = pendingFile();
        return f == null ? 0L : f.length();
    }

    // ------------------------------------------------------------ 下载

    /**
     * 下载清单里指定的 APK 并调起安装。
     * 清单缺 apk 信息时按约定文件名 billiards-cn-v<version>.apk 兜底，
     * 保证任何历史清单都能走「应用内下载」，不再回退到浏览器。
     */
    public void downloadAndInstall(final OtaCore.Manifest m) {
        if (downloading) return;
        if (m == null) return;

        final String ver = m.apkVersion != null && m.apkVersion.length() > 0
                ? m.apkVersion : m.version;
        String rawName = m.apkName != null ? m.apkName.trim() : "";
        final String name = sanitizeName(rawName, ver);
        final String sha = m.apkSha1 == null ? "" : m.apkSha1;
        final String sha256 = m.apkSha256 == null ? "" : m.apkSha256;
        final long size = m.apkSize;
        final String base = m.base != null && m.base.length() > 0 ? m.base : HotUpdater.UPDATE_URL;

        File dir = ApkProvider.dir(act);
        if (!dir.exists() && !dir.mkdirs()) {
            toast("无法创建安装包目录");
            return;
        }
        final File dst = new File(dir, name);

        downloading = true;
        state("apk-downloading", "正在下载安装包 v" + ver + "…");
        lastPct = -1;
        ui.post(new Runnable() {
            @Override
            public void run() {
                showProgress(ver);
            }
        });

        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    // 上次已经下过同一个包（例如安装被取消后再次点下载）：
                    // 先按清单 SHA-1 校验，命中就不重复占流量。
                    boolean reused = false;
                    if (dst.isFile() && dst.length() > 0
                            && (size <= 0 || dst.length() == size)) {
                        boolean ok;
                        if (sha256.length() > 0) {
                            ok = sha256.equalsIgnoreCase(OtaCore.sha256(dst));
                        } else if (sha.length() > 0) {
                            ok = sha.equalsIgnoreCase(OtaCore.sha1(dst));
                        } else {
                            ok = true;
                        }
                        if (ok) {
                            reused = true;
                        } else {
                            dst.delete();
                        }
                    }
                    if (!reused) {
                        String url = OtaCore.url(base, name, HotUpdater.SHARECODE,
                                String.valueOf(System.currentTimeMillis()));
                        OtaCore.downloadFile(url, dst, size, sha, sha256,
                                new OtaCore.Progress() {
                                    @Override
                                    public void onProgress(long done, long total) {
                                        paintProgress(done, total);
                                    }
                                }, 0, size, 8000, 30000);
                    }

                    savePending(dst, ver, sha, sha256, name);
                    downloading = false;
                    dismissProgress();
                    state("apk-ready", "安装包已下载 v" + ver + "，可安装");
                    ui.post(new Runnable() {
                        @Override
                        public void run() {
                            promptInstall(ver, dst.length());
                        }
                    });
                } catch (final Throwable e) {
                    downloading = false;
                    dismissProgress();
                    state("error", "安装包下载失败：" + shortMsg(e));
                    toast("安装包下载失败：" + shortMsg(e));
                }
            }
        }, "apk-download");
        t.setDaemon(true);
        t.start();
    }

    private static String sanitizeName(String name, String ver) {
        String fallback = "billiards-cn-v" + ver + ".apk";
        if (name == null || name.length() == 0) name = fallback;
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) name = name.substring(slash + 1);
        if (name.length() == 0 || name.contains("..")) name = fallback;
        if (!name.toLowerCase().endsWith(".apk")) name = name + ".apk";
        return name;
    }

    // ------------------------------------------------------------ 安装

    /**
     * 安装已下载的 APK（设置页按钮 / 更新弹窗共用）。
     *
     * @return false = 没有可安装的包；true = 已开始校验并准备调起安装器
     */
    public boolean installPending() {
        final File f = pendingFile();
        if (f == null) {
            toast("没有已下载的安装包");
            return false;
        }
        if (installing) return true;
        installing = true;
        final String sha = prefs().getString(K_SHA, "");
        final String sha256 = prefs().getString(K_SHA256, "");
        final String ver = pendingVersion();
        state("apk-installing", "正在校验并调起安装 v" + ver + "…");
        toast("正在校验安装包…");

        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (sha256 != null && sha256.length() > 0) {
                        if (!sha256.equalsIgnoreCase(OtaCore.sha256(f))) {
                            f.delete();
                            clearPending();
                            installing = false;
                            state("error", "安装包校验失败，已删除，请重新检查更新");
                            toast("安装包不完整，已删除，请在设置里重新检查更新");
                            return;
                        }
                    } else if (sha != null && sha.length() > 0) {
                        String got = OtaCore.sha1(f);
                        if (!sha.equalsIgnoreCase(got)) {
                            f.delete();
                            clearPending();
                            installing = false;
                            state("error", "安装包校验失败，已删除，请重新检查更新");
                            toast("安装包不完整，已删除，请在设置里重新检查更新");
                            return;
                        }
                    }
                } catch (Throwable e) {
                    // 校验读盘失败不阻断安装，交给系统安装器做最终校验
                }
                ui.post(new Runnable() {
                    @Override
                    public void run() {
                        launchOrAskPermission(f);
                    }
                });
            }
        }, "apk-verify");
        t.setDaemon(true);
        t.start();
        return true;
    }

    private void launchOrAskPermission(final File f) {
        if (!canInstallPackages(act)) {
            installing = false;
            prefs().edit().putBoolean(K_WAIT, true).apply();
            state("apk-perm", "请允许本应用安装未知来源应用");
            toast("请允许本应用安装未知应用，返回后会自动继续");
            try {
                Intent i = new Intent(ACTION_UNKNOWN_SOURCES);
                i.setData(Uri.parse("package:" + act.getPackageName()));
                act.startActivity(i);
            } catch (Throwable t) {
                toast("请在系统设置中允许本应用安装未知应用");
            }
            return;
        }
        launchInstaller(f);
    }

    /** 用 content:// 把 APK 交给系统安装器；不经过浏览器 */
    private void launchInstaller(File f) {
        Uri uri = ApkProvider.uriFor(f);
        Intent it = new Intent(Intent.ACTION_VIEW);
        it.setDataAndType(uri, MIME_APK);
        it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_ACTIVITY_NEW_TASK);
        // 部分 ROM 的安装器只认 ClipData 里的授权，补一份更稳。
        // 编译期 android.jar 是旧版（无 Intent.setClipData），用反射调用。
        try {
            java.lang.reflect.Method m = Intent.class.getMethod(
                    "setClipData", android.content.ClipData.class);
            m.invoke(it, android.content.ClipData.newRawUri("apk", uri));
        } catch (Throwable ignored) {
        }
        try {
            act.startActivity(it);
            state("apk-installing", "已调起系统安装，按提示完成即可");
            return;
        } catch (Throwable ignored) {
        }
        // 极少数设备没有处理 ACTION_VIEW 的安装器，退回旧版 ACTION_INSTALL_PACKAGE
        try {
            Intent it2 = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            it2.setDataAndType(uri, MIME_APK);
            it2.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(it2);
            state("apk-installing", "已调起系统安装，按提示完成即可");
        } catch (Throwable t) {
            installing = false;
            state("error", "未找到系统安装程序，无法安装");
            toast("未找到系统安装程序，无法安装");
        }
    }

    // ------------------------------------------------------------ 生命周期

    /** onResume：清理已装成功的包；从授权页返回则继续安装 */
    public void onResume() {
        installing = false; // 从安装器 / 授权页返回，允许再次触发
        cleanupIfInstalled();
        if (prefs().getBoolean(K_WAIT, false)) {
            if (canInstallPackages(act)) {
                prefs().edit().putBoolean(K_WAIT, false).apply();
                ui.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        installPending();
                    }
                }, 350);
            } else {
                // 用户从授权页返回但没有打开开关：不要再挂「待自动安装」，
                // 避免以后某次无关的授权被误判为同意，突然弹出安装。
                prefs().edit().putBoolean(K_WAIT, false).apply();
                state("apk-ready", "安装包已下载，可在设置里再次安装");
            }
        }
    }

    /**
     * 安装成功判定：当前包版本 >= 待装版本，说明系统已替换成新版，
     * 此时安装包没用了，删除。版本没变（用户取消 / 安装失败）则保留，供重试。
     */
    public void cleanupIfInstalled() {
        SharedPreferences p = prefs();
        String path = p.getString(K_PATH, "");
        String ver = p.getString(K_VER, "");
        if (path.length() > 0 && ver.length() > 0
                && OtaCore.compareVersion(versionName(act), ver) >= 0) {
            new File(path).delete();
            clearPending();
        }
        // 顺手清理上次中断留下的 .part 与目录里非当前待装的 apk
        File dir = ApkProvider.dir(act);
        File[] files = dir.listFiles();
        if (files == null) return;
        String keep = p.getString(K_PATH, "");
        for (File f : files) {
            if (f.getName().endsWith(".part")) {
                f.delete();
            } else if (f.isFile() && f.getName().endsWith(".apk")
                    && !f.getAbsolutePath().equals(keep)) {
                f.delete();
            }
        }
    }

    /** 静态入口：MY_PACKAGE_REPLACED 广播里调用（此时进程可能刚被系统重建） */
    public static void cleanupAfterUpdate(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        String path = p.getString(K_PATH, "");
        String ver = p.getString(K_VER, "");
        if (path.length() > 0 && ver.length() > 0
                && OtaCore.compareVersion(versionName(c), ver) >= 0) {
            new File(path).delete();
            p.edit().remove(K_PATH).remove(K_VER).remove(K_SHA).remove(K_SHA256).remove(K_NAME)
                    .remove(K_WAIT).apply();
        }
    }

    // ------------------------------------------------------------ 内部工具

    private File pendingFile() {
        String path = prefs().getString(K_PATH, "");
        if (path.length() == 0) return null;
        File f = new File(path);
        if (!f.isFile() || f.length() == 0) {
            clearPending();
            return null;
        }
        return f;
    }

    private void savePending(File f, String ver, String sha, String sha256, String name) {
        prefs().edit()
                .putString(K_PATH, f.getAbsolutePath())
                .putString(K_VER, ver)
                .putString(K_SHA, sha == null ? "" : sha)
                .putString(K_SHA256, sha256 == null ? "" : sha256)
                .putString(K_NAME, name)
                .apply();
    }

    private void clearPending() {
        prefs().edit().remove(K_PATH).remove(K_VER).remove(K_SHA).remove(K_SHA256)
                .remove(K_NAME).remove(K_WAIT).apply();
    }

    private void promptInstall(final String ver, final long size) {
        try {
            ThemedDialog.build(act)
                    .title("安装包已下载")
                    .message("v" + ver + " 安装包已下载（" + human(size) + "）。\n\n"
                            + "点击「立即安装」将直接调起系统安装，不需要打开浏览器；"
                            + "安装成功后安装包会自动删除。\n\n"
                            + "如果安装中途退出或失败，可以稍后在「设置 → 游戏更新」里点「立即安装」重试，"
                            + "无需重新下载。")
                    .positive("立即安装", new android.content.DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(android.content.DialogInterface d, int w) {
                            d.dismiss();
                            installPending();
                        }
                    })
                    .negative("稍后", new android.content.DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(android.content.DialogInterface d, int w) {
                            d.dismiss();
                            state("apk-ready", "安装包已下载，可在设置里安装");
                        }
                    })
                    .show();
        } catch (Throwable t) {
            toast("安装包已下载，请在设置 → 游戏更新中点击安装");
        }
    }

    private void showProgress(String ver) {
        progressVer = ver;
        try {
            progress = ThemedDialog.progress(act, "正在下载安装包",
                    "v" + ver + "\n0%");
        } catch (Throwable ignored) {
            progress = null;
        }
    }

    private void paintProgress(long done, long total) {
        if (total <= 0) return;
        final int pct = (int) (done * 100 / total);
        if (pct == lastPct) return;
        lastPct = pct;
        if (pct % 10 == 0) {
            state("apk-downloading", "正在下载安装包 " + human(done) + " / " + human(total));
        }
        ui.post(new Runnable() {
            @Override
            public void run() {
                ThemedDialog.ProgressHandle h = progress;
                if (h != null) {
                    h.update(pct, "v" + progressVer + "  " + human(done)
                            + " / " + human(total) + "（" + pct + "%）");
                }
            }
        });
    }

    private void dismissProgress() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (progress != null) progress.dismiss();
                } catch (Throwable ignored) {
                }
                progress = null;
            }
        });
    }

    private void state(String s, String msg) {
        Host h = host;
        if (h != null) h.apkState(s, msg);
    }

    private void toast(final String msg) {
        Host h = host;
        if (h != null) {
            h.apkToast(msg);
            return;
        }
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

    private SharedPreferences prefs() {
        return act.getSharedPreferences(PREF, Activity.MODE_PRIVATE);
    }

    private static boolean canInstallPackages(Context c) {
        try {
            if (android.os.Build.VERSION.SDK_INT < 26) return true;
            Object pm = c.getPackageManager();
            java.lang.reflect.Method m = pm.getClass().getMethod("canRequestPackageInstalls");
            Object r = m.invoke(pm);
            return !(r instanceof Boolean) || ((Boolean) r).booleanValue();
        } catch (Throwable t) {
            return true; // 反射失败时交给系统安装器自己判断
        }
    }

    private static String versionName(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Throwable t) {
            return "0.0.0";
        }
    }

    private static String human(long n) {
        return OtaCore.human(n);
    }

    private static String shortMsg(Throwable t) {
        String s = t == null ? null : t.getMessage();
        if (s == null || s.length() == 0) return t == null ? "未知错误" : t.getClass().getSimpleName();
        return s.length() > 120 ? s.substring(0, 120) : s;
    }
}
