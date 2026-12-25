package com.tailuge.billiards.cn;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.AssetManager;
import android.net.Uri;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.InputStream;

public class MainActivity extends Activity {

    private WebView webView;
    /** v1.3.65：局域网对战 JSBridge（页面侧 window.__lan） */
    private LanBridge lanBridge;
    /** v1.15.0：内容热更新（页面侧 window.__upd），负责增量下载与目录切换 */
    private HotUpdater hotUpdater;
    /** v2.0.36：导出文本文件（页面侧 window.__save），解决 WebView 吞掉 Blob 下载 */
    private FileBridge fileBridge;
    /** v2.0.36：<input type=file> 的系统文件选择回调 */
    private android.webkit.ValueCallback<Uri[]> pendingFileChooser = null;
    private static final int REQUEST_FILE_CHOOSER = 43117;
    /** v2.0.37：文件选择期间临时切竖屏（横屏下系统文件选择器极难用），选完恢复横屏 */
    private boolean restoreOrientationPending = false;
    /** v1.8.8：返回键连按节流（evaluateJavascript 回执是异步的，避免叠加后退） */
    private long lastBackAt = 0L;

    /**
     * 虚拟域名。
     *
     * 为什么不直接用 file:///android_asset/ ？
     *   three.js 的 FileLoader 走 fetch() 加载 gltf / bin / 纹理 / 音效，
     *   而 Blink 内核在 file:// 页面里直接拒绝 fetch 任何 file:// 资源
     *   （"URL scheme file is not supported"），且无法通过任何 WebSettings 开关放开。
     *   结果就是桌子模型和纹理全部加载失败，3D 场景为空 —— 表现为进游戏后一片黑。
     *
     * 解法：把页面挂在一个不存在的域名下，再用 shouldInterceptRequest
     *   把请求转回 APK 内的 assets。这样页面 origin 正常、fetch 完全正常，
     *   同时所有流量都被本地拦截，不产生任何真实网络请求，依旧是纯离线。
     *
     * ★ v1.3.78：协议由 https 改为 http —— 这是「局域网对战连不上」的真正根因。
     *   局域网对战要连的是**明文 WebSocket**（主机侧 ws://127.0.0.1:PORT，
     *   客机侧 ws://<对方IP>:PORT）。而此前页面 origin 是 https://billiards.local/，
     *   从 https 页面发起 ws:// 属于**主动混合内容（active mixed content）**，
     *   Blink 在 new WebSocket() 的那一刻就做协议校验并**直接拦截**，
     *   连 TCP 都不会发出去（控制台报 "Mixed Content: ... insecure WebSocket ...
     *   This request has been blocked; this endpoint must be available over WSS"）。
     *
     *   两个此前的误判，这里一并写清楚以免后人重蹈：
     *     1) WebSettings.setMixedContentMode(MIXED_CONTENT_ALWAYS_ALLOW) 对
     *        WebSocket **不生效** —— 该开关只覆盖 img/script/fetch/XHR 那类子资源，
     *        Chromium 有意把 WebSocket 排除在外（属主动混内容，唯一解是 wss）。
     *     2) android:usesCleartextTraffic="true" 也**管不到 WebView 的 ws://** ——
     *        它约束的是平台网络栈（HttpURLConnection / OkHttp / 原生 Socket）的
     *        明文策略。该属性已在 APK 里正确注入（二进制 manifest 实测为 true），
     *        但页面里的 ws:// 根本不经过它。
     *
     *   因此唯一改动是让页面与 ws:// **同处明文上下文**：origin 用 http://，
     *   混合内容规则即不适用，new WebSocket("ws://...") 正常工作。
     *   本 App 不依赖任何需要安全上下文的能力（摄像头 / 定位 / ServiceWorker /
     *   getUserMedia），http:// 虚拟域名不会带来功能损失；所有资源仍走
     *   shouldInterceptRequest 本地拦截，离线属性完全不变。
     */
    private static final String VHOST = "http://billiards.local/";
    private static final String ASSET_ROOT = "dist";

    // 对应 android.view.View 的系统 UI 标志（当前 android.jar 常量表不全，用数值兼容）
    private static final int SYSTEM_UI_FLAG_IMMERSIVE_STICKY = 0x00001000;
    private static final int SYSTEM_UI_FLAG_FULLSCREEN = 0x00000004;
    private static final int SYSTEM_UI_FLAG_HIDE_NAVIGATION = 0x00000002;
    private static final int SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN = 0x00000400;
    private static final int SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION = 0x00000200;
    private static final int SYSTEM_UI_FLAG_LAYOUT_STABLE = 0x00000100;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_FULLSCREEN,
            WindowManager.LayoutParams.FLAG_FULLSCREEN
        );
        applyImmersive();
        // v2.7.2：所有页面（含游戏画面）刘海屏直接全屏绘制，无需躲避
        applyCutoutMode();

        try {
        // v1.23.46：用自定义 WebView 掐掉原生长按菜单（图片识别/Lens/复制）。
        // 该菜单由原生 ActionMode 浮层弹出，不走 DOM 的 contextmenu 事件，
        // 前端 JS 拦不住；覆写 startActionMode 返回 null 从根上禁用。
        webView = new NoLongPressWebView(this);
        // 强制硬件加速，否则部分设备上 WebGL 上下文无法创建
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);      // 已改走虚拟域名，不再需要 file 访问
        // v2.0.36：必须允许 content:// —— 导入回放时文件选择器返回的是 content Uri，
        // 关掉会导致选完文件页面侧读不到内容。
        s.setAllowContentAccess(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // v1.3.7：让 WebView 以设备物理宽度布局（铺满宽度），并禁用「总览缩放」，
        // 配合页面 JS 实测 innerHeight 写入 --vh，使主菜单精确铺满整屏。
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);

        // v2.4.6：换用完整官方 Android 34 平台后直接调用，不再反射 softSet。
        s.setMediaPlaybackRequiresUserGesture(false);
        // P0（v2.4.5）安全收紧：已改走虚拟域名 http://billiards.local，资源全部由
        // shouldInterceptRequest 从 assets 读取，不需要任何 file:// 跨源访问。
        // 旧代码把这两项置 true 属经典 WebView 漏洞面（注入 HTML 即可读本地文件）；
        // 显式关掉，保持与 setAllowFileAccess(false) 一致。
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);

        // P0（v2.4.5）安全收紧：页面 origin 已是 http://，局域网 ws:// 与页面同处
        // 明文上下文，不再需要放宽混合内容（旧代码 MIXED_CONTENT_ALWAYS_ALLOW = 0）。
        // 改为 NEVER_ALLOW = 1；离线拦截与局域网 ws:// 均不受影响。
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        // v1.3.65：局域网对战 JSBridge —— 页面经 window.__lan 控制进程内
        // WebSocket 服务端（见 LanBridge / LanServer）。
        lanBridge = new LanBridge(this);
        webView.addJavascriptInterface(lanBridge, "__lan");

        // v1.15.0：内容热更新。装一次安装包，之后每次改版只需后台拉几百 KB
        // 的差异文件，下次启动自动生效 —— 不再需要用户下载 30MB 的 APK 覆盖安装。
        hotUpdater = new HotUpdater(this, webView);
        webView.addJavascriptInterface(hotUpdater, "__upd");

        // v2.0.36：导出文件保存桥（写入系统「下载」目录并返回路径给页面提示）。
        fileBridge = new FileBridge(this);
        webView.addJavascriptInterface(fileBridge, "__save");

        webView.setWebViewClient(new WebViewClient() {

            /**
             * 所有请求都在本地解决：命中虚拟域名的转 assets，其余一律拒绝。
             * 这样即使页面里残留了外链，也不会真的发出网络请求。
             */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url == null) {
                    return null;
                }
                if (url.startsWith(VHOST)) {
                    return serveAsset(url.substring(VHOST.length()));
                }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    // 离线应用，屏蔽一切外部请求
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url == null) {
                    return false;
                }
                // 站内跳转（menu.html -> index.html）放行
                if (url.startsWith(VHOST)) {
                    return false;
                }
                // 外链（如"关于"页的 GitHub 项目地址）交给系统浏览器打开。
                // 应用自身仍然不发起任何网络请求，也不申请 INTERNET 权限，
                // 离线属性保持不变。
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    openExternally(url);
                }
                return true;
            }

            /**
             * 渲染进程崩溃（通常是 GPU / WebGL 在该机型上不兼容）时，
             * 默认行为是系统直接强杀进程（表现就是"点图标即闪退"）。
             * 这里接管它：返回 true 阻止强杀，并弹出可读的错误信息，
             * 让用户/开发者能看到真实原因，而不是无声闪退。
             */
            // v2.4.6：完整官方 Android 34 平台已声明该方法，恢复 @Override 编译期校验。
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                boolean didCrash = detail != null && detail.didCrash();
                // v2.4.4：旧实现一见渲染进程退出就 rollback，把用户全部 OTA 内容删光
                // （表现：弹一句内存不足，重开直接退回装机旧版）。现在改为「先恢复、
                // 连续异常才回退」：普通内存回收/偶发崩溃只重启页面并保留当前 OTA；
                // 同一版本 60 秒内连续第 2 次退出才回退内置版本。
                boolean rolledBack = false;
                try {
                    if (hotUpdater != null) rolledBack = hotUpdater.handleRenderProcessGone(didCrash);
                } catch (Throwable ignored) {}
                final String tip = rolledBack
                    ? "界面进程连续异常，已回退到内置版本并重启"
                    : (didCrash
                        ? "界面进程异常，正在自动恢复…"
                        : "内存紧张，界面进程已自动重启…");
                try {
                    android.widget.Toast.makeText(
                        getApplicationContext(), tip, android.widget.Toast.LENGTH_LONG
                    ).show();
                } catch (Throwable ignored) {}
                // 渲染进程已退出的 WebView 无法继续渲染（表现为黑屏），必须销毁重建。
                // 这里直接重建 Activity：onCreate 会重新创建 WebView、桥接与热更新实例。
                try {
                    if (webView != null) {
                        try { webView.destroy(); } catch (Throwable ignored) {}
                        webView = null;
                    }
                    new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                        new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    recreate();
                                } catch (Throwable t) {
                                    try { finish(); } catch (Throwable ignored) {}
                                }
                            }
                        }, 350
                    );
                } catch (Throwable ignored) {}
                return true;
            }

            /**
             * v1.3.7：页面加载完成后，触发一次 JS 尺寸适配（实测 innerHeight 写入 --vh），
             * 确保 WebView 完成自身布局后再把主菜单铺满整屏。
             */
            @Override
            public void onPageFinished(WebView view, String url) {
                // v2.7.2：游戏画面全屏不避让；把摄像头位置注入前端，仅回放列表右挪
                applyCutoutMode();
                injectCutoutMetrics(view);
                // v1.8.4：回到主菜单就清空 WebView 历史。
                //
                // 病根（用户报「退出主菜单后，系统返回键又回到游戏」）：
                // play.html 为了拦返回键自己 pushState 过一条记录，退出时用
                // location.replace 只替换了「当前」条目，play.html 那条仍留在
                // 历史里 → 在 menu.html 按返回，canGoBack() 为真，直接回游戏。
                // 主菜单是应用根页面，正确语义是「返回 = 退出应用」，因此这里
                // 一旦落到 menu.html 就清空历史，返回键便不再回游戏。
                if (url != null && url.contains("menu.html")) {
                    try { view.clearHistory(); } catch (Throwable ignored) {}
                    // v1.15.5：对局期间挂起的「发现新版本，是否更新」询问，回到主菜单补上
                    try { hotUpdater.onMenuShown(); } catch (Throwable ignored) {}
                }
                softEvaluate(
                    "(function(){try{window.__fitViewport&&window.__fitViewport()}catch(e){}})()"
                );
                // v1.3.72：页面加载完成后，主动把本机网络诊断推给页面（兜底双通道）。
                // 主通道是页面经 window.__lan.lanInfo() 拉取；这里由 Java 主动 evaluateJavascript
                // 调 window.__lanPush，即使 JSBridge 在某些 ROM 上注入偏晚 / 偶发不暴露，
                // 页面也能拿到 IP（见 LanBridge.pushLanInfo）。延迟 600ms 等页面 JS 注册好
                // window.__lanPush 再推，避免推送过早被吞。
                if (lanBridge != null) {
                    view.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            try { lanBridge.pushLanInfo(); } catch (Throwable ignored) {}
                        }
                    }, 600);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            // 把 JS console 转发到 logcat，便于排查渲染问题
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage cm) {
                android.util.Log.d("BilliardsWeb",
                    "[" + cm.messageLevel() + "] " + cm.sourceId()
                    + ":" + cm.lineNumber() + " " + cm.message());
                return true;
            }

            // v2.0.36：支持页面 <input type=file> —— 导入回放的文件选择器。
            // 此前壳里没实现 onShowFileChooser，点「导入回放」完全没反应。
            @Override
            public boolean onShowFileChooser(WebView view,
                                             android.webkit.ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (pendingFileChooser != null) {
                    try { pendingFileChooser.onReceiveValue(null); } catch (Throwable ignored) {}
                }
                pendingFileChooser = filePathCallback;
                // v2.0.37：系统文件选择器在横屏下可用性很差（截图中列表被压扁），
                // 打开前临时切到竖屏，选完在 onActivityResult / onResume 恢复横屏。
                try {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                    restoreOrientationPending = true;
                } catch (Throwable ignored) {}
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    startActivityForResult(Intent.createChooser(intent, "选择回放文件"), REQUEST_FILE_CHOOSER);
                    return true;
                } catch (Throwable t) {
                    pendingFileChooser = null;
                    restoreGameOrientation();
                    if (filePathCallback != null) {
                        try { filePathCallback.onReceiveValue(null); } catch (Throwable ignored) {}
                    }
                    return false;
                }
            }
        });

        webView.loadUrl(VHOST + "menu.html");
        // v1.15.0：首屏之后再检查更新，避免和启动抢带宽 / 抢 CPU
        try { hotUpdater.startDeferred(); } catch (Throwable ignored) {}
        } catch (Throwable t) {
            showFatal("启动失败（" + t.getClass().getSimpleName() + "）：\n"
                + (t.getMessage() == null ? "无错误信息" : t.getMessage()));
        }
    }

    /** 用系统默认浏览器打开外部链接；没有可用浏览器时静默忽略 */
    private void openExternally(String url) {
        try {
            android.content.Intent i = new android.content.Intent(
                android.content.Intent.ACTION_VIEW,
                android.net.Uri.parse(url)
            );
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Throwable t) {
            android.util.Log.w("BilliardsLink", "无法打开外链: " + url);
        }
    }

    /** 把虚拟域名下的路径映射到 APK 内 assets/dist 下的文件 */
    private WebResourceResponse serveAsset(String rawPath) {
        String path = rawPath;

        // 去掉 query / fragment：index.html?ruletype=nineball 这类要能命中
        int cut = path.indexOf('?');
        if (cut >= 0) {
            path = path.substring(0, cut);
        }
        cut = path.indexOf('#');
        if (cut >= 0) {
            path = path.substring(0, cut);
        }
        if (path.length() == 0) {
            path = "menu.html";
        }
        // 防目录穿越
        if (path.contains("..")) {
            return new WebResourceResponse("text/plain", "utf-8", null);
        }

        try {
            // v1.15.0：优先读热更新目录（files/ota/<current>/），没有覆盖才回退内置 assets。
            // 没有更新时行为与旧版本完全一致，零回归。
            if (hotUpdater != null) {
                HotUpdater.Hit hit = hotUpdater.open(path);
                if (hit.blocked) {
                    // 新版本显式删除了该文件，必须 404，不能回退到 assets 里的旧副本
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
                if (hit.stream != null) {
                    return new WebResourceResponse(mimeOf(path), encodingOf(path), hit.stream);
                }
            }
            InputStream in = getAssets().open(ASSET_ROOT + "/" + path);
            WebResourceResponse resp = new WebResourceResponse(mimeOf(path), encodingOf(path), in);
            return resp;
        } catch (Exception e) {
            android.util.Log.w("BilliardsAsset", "缺失资源: " + path);
            return new WebResourceResponse("text/plain", "utf-8", null);
        }
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".gltf")) return "model/gltf+json";
        if (p.endsWith(".bin")) return "application/octet-stream";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ogg")) return "audio/ogg";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    /** 二进制资源必须返回 null 编码，否则 WebView 会按文本处理导致数据损坏 */
    private static String encodingOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm") || p.endsWith(".js")
            || p.endsWith(".mjs") || p.endsWith(".css") || p.endsWith(".json")
            || p.endsWith(".gltf") || p.endsWith(".svg")) {
            return "utf-8";
        }
        return null;
    }


    /** LanBridge 回调线程 → UI 线程执行 */
    public void runOnUi(Runnable r) {
        runOnUiThread(r);
    }

    private void applyImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | SYSTEM_UI_FLAG_FULLSCREEN
                | SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | SYSTEM_UI_FLAG_LAYOUT_STABLE
        );
    }

    /**
     * v2.7.2：游戏画面中刘海屏直接全屏，无需躲避 —— 所有页面恒为 SHORT_EDGES。
     * 页面侧左右安全区已归零；只有回放模式的左侧片段列表会根据摄像头位置右挪，
     * 由 {@link #injectCutoutMetrics(WebView)} 把真实 cutout 宽度注入前端。
     */
    private void applyCutoutMode() {
        if (android.os.Build.VERSION.SDK_INT < 27) return;
        try {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        } catch (Throwable ignored) {}
    }

    /**
     * v2.7.2：读取 Android DisplayCutout 的 boundingRects，自动识别摄像头在左/右/上，
     * 把像素宽度注入 window.__CUTOUT__ 并触发前端重算 --notch-shift。
     * 仅回放列表使用该偏移，游戏画面本身保持全屏不避让。
     */
    private void injectCutoutMetrics(final WebView view) {
        if (android.os.Build.VERSION.SDK_INT < 28 || view == null) return;
        try {
            android.view.WindowInsets insets =
                getWindow().getDecorView().getRootWindowInsets();
            if (insets == null) return;
            android.view.DisplayCutout cutout = insets.getDisplayCutout();
            int left = 0, right = 0, top = 0;
            int midX = getResources().getDisplayMetrics().widthPixels / 2;
            if (cutout != null) {
                for (android.graphics.Rect r : cutout.getBoundingRects()) {
                    if (r.width() >= r.height()) {
                        // 横屏短边刘海/挖孔：按中心 x 归属左侧或右侧
                        if (r.centerX() < midX) left = Math.max(left, r.width());
                        else right = Math.max(right, r.width());
                    } else {
                        top = Math.max(top, r.height());
                    }
                }
            }
            String js = "(function(){window.__CUTOUT__={\"left\":" + left +
                ",\"right\":" + right + ",\"top\":" + top + "};" +
                "if(window.updateNotchShift)window.updateNotchShift();})()";
            view.evaluateJavascript(js, null);
        } catch (Throwable ignored) {}
    }

    /** v2.0.37：文件选择结束后恢复游戏横屏（sensorLandscape） */
    private void restoreGameOrientation() {
        if (!restoreOrientationPending) return;
        restoreOrientationPending = false;
        try {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } catch (Throwable ignored) {}
    }

    /**
     * v2.3.1：打开系统文件管理器（回放目录）前临时切竖屏。
     * 与「导入回放」的 onShowFileChooser 同一套机制：横屏下系统文件列表被压扁，
     * 临时切竖屏便于浏览；返回时由 onResume 的 restoreGameOrientation() 恢复横屏。
     * 供 FileBridge.openFolder() 调用。
     */
    public void prepareFileManagerOrientation() {
        try {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            restoreOrientationPending = true;
        } catch (Throwable ignored) {}
    }

    /** v2.3.1：FileBridge 打开回放目录失败时立即恢复横屏，避免卡在竖屏。 */
    public void restoreFileManagerOrientation() {
        restoreGameOrientation();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_FILE_CHOOSER) {
            restoreGameOrientation();
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                Uri uri = data.getData();
                if (uri != null) results = new Uri[]{uri};
            }
            if (pendingFileChooser != null) {
                try { pendingFileChooser.onReceiveValue(results); } catch (Throwable ignored) {}
                pendingFileChooser = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // v1.8.8：返回键**绝不再无条件吞掉**。
        //
        // 旧实现（≤ v1.8.7）只要当前 URL 是 play.html 就调用 __onAndroidBack()
        // 然后直接 return —— 只要 JS 一侧没接住（脚本没加载成功 / 被别的脚本
        // 覆盖 / 执行报错），这一次返回就被完全丢弃：界面没有任何反应，而且
        // 游戏内所有界面（对局、回放、结算）都是同一个 URL，表现就是
        // 「所有界面都无法返回」的严重 bug。
        //
        // 现在改成带回执：只有页面明确返回 true（= 我已弹窗 / 已关闭预览 /
        // 已回退子屏）才认为处理完毕；返回 false 或没有回执，一律退回原生行为
        // （有历史就后退，没有就退出应用），保证返回键永远有结果。
        long now = System.currentTimeMillis();
        if (now - lastBackAt < 260) return; // 连按节流：避免异步回执叠加
        lastBackAt = now;

        String url = webView.getUrl();
        if (url != null && url.contains("/play.html")) {
            evaluateJs(
                "(function(){try{if(typeof window.__onAndroidBack==='function'){window.__onAndroidBack();return true}}catch(e){}return false})()",
                new JsCallback() {
                    @Override
                    public void onResult(String value) {
                        if (!"true".equals(value)) backFallback();
                    }
                }
            );
            return;
        }
        // 主菜单是多屏 SPA：先问页面「是否还在子屏」。返回 true 表示它已经
        // 自己回退了一层；否则才交给系统（有历史后退，主屏直接退出应用）。
        if (url != null && url.contains("/menu.html")) {
            evaluateJs(
                "(function(){try{if(typeof window.__onMenuBack==='function'){return window.__onMenuBack()===true}}catch(e){}return false})()",
                new JsCallback() {
                    @Override
                    public void onResult(String value) {
                        if (!"true".equals(value)) backFallback();
                    }
                }
            );
            return;
        }
        backFallback();
    }

    /** v1.8.8：原生兜底 —— 能后退就后退，不能就退出（等同系统默认返回） */
    private void backFallback() {
        try {
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
                return;
            }
        } catch (Throwable ignored) {}
        try {
            finish();
        } catch (Throwable ignored) {}
    }

    /** v1.8.8：JS 执行结果回调（主线程） */
    public interface JsCallback {
        void onResult(String value);
    }

    /**
     * v1.8.8：带回执地执行 JS。
     *
     * 回调 value 为 null 表示「拿不到回执」（旧内核没有 evaluateJavascript），
     * 调用方必须按「页面未处理」来兜底，绝不能静默吞掉用户的返回操作。
     */
    public void evaluateJs(String script, final JsCallback callback) {
        if (webView == null) {
            if (callback != null) callback.onResult(null);
            return;
        }
        try {
            java.lang.reflect.Method m = webView.getClass().getMethod(
                "evaluateJavascript", String.class, android.webkit.ValueCallback.class
            );
            android.webkit.ValueCallback<String> vc = null;
            if (callback != null) {
                vc = new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(final String value) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                try { callback.onResult(value); } catch (Throwable ignored) {}
                            }
                        });
                    }
                };
            }
            m.invoke(webView, script, vc);
        } catch (Throwable t) {
            try { webView.loadUrl("javascript:void(" + script + ")"); } catch (Throwable ignored) {}
            if (callback != null) callback.onResult(null);
        }
    }

    /** 反射调用 WebView.evaluateJavascript(String, ValueCallback)，调不到就忽略 */
    public void softEvaluate(String script) {
        if (webView == null) {
            return;
        }
        try {
            java.lang.reflect.Method m = webView.getClass().getMethod(
                "evaluateJavascript", String.class, android.webkit.ValueCallback.class
            );
            m.invoke(webView, script, null);
        } catch (Throwable t) {
            // 该 API 不存在或调用失败，回退到 loadUrl 触发 JS 执行（不推荐，仅保底）
            try { webView.loadUrl("javascript:void(" + script + ")"); } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        // P0（v2.4.5）：与 onPause 配对恢复 WebView 渲染/定时器
        if (webView != null) {
            try { webView.onResume(); } catch (Throwable ignored) {}
        }
        applyImmersive();
        // v2.0.37：兜底 —— 用户若通过返回键等方式离开文件选择器且没走到 onActivityResult，
        // 回来时也要把横屏锁回去，避免整个游戏卡在竖屏。
        restoreGameOrientation();
        // v1.23.2：清理已安装成功的 APK；若刚从「安装未知应用」授权页返回，
        // 会自动继续调起系统安装。
        if (hotUpdater != null) {
            try { hotUpdater.onResume(); } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onPause() {
        // P0（v2.4.5）：应用退后台时暂停 WebView（渲染/定时器），
        // 避免后台继续耗电；与 onResume 的 webView.onResume() 配对。
        if (webView != null) {
            try { webView.onPause(); } catch (Throwable ignored) {}
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        // v2.4.4：销毁 WebView，释放渲染资源（也避免重建 Activity 时旧实例残留）
        if (webView != null) {
            // v2.4.5：销毁前先从父容器移除并停止加载，避免 WebView 泄漏
            try { webView.stopLoading(); } catch (Throwable ignored) {}
            try {
                android.view.ViewParent parent = webView.getParent();
                if (parent instanceof android.view.ViewGroup) {
                    ((android.view.ViewGroup) parent).removeView(webView);
                }
            } catch (Throwable ignored) {}
            try { webView.destroy(); } catch (Throwable ignored) {}
            webView = null;
        }
        // v1.3.65：页面/Activity 销毁时停掉局域网服务端，释放端口与线程
        if (lanBridge != null) {
            try { lanBridge.stopServer(); } catch (Throwable ignored) {}
            // v1.3.81：同时断开原生 WebSocket 客户端，避免泄漏连接
            try { lanBridge.wsClose(); } catch (Throwable ignored) {}
            lanBridge = null;
        }
        super.onDestroy();
    }

    /**
     * v1.1.10：折叠屏折叠/展开时系统触发 Configuration 变化。
     * AndroidManifest 已声明 configChanges，Activity 不重建，WebView 状态保留。
     * 这里在配置变化时向 WebView 注入一次 resize 事件，让 JS 层主动重建渲染器
     * 并重新渲染一帧，避免折叠后黑屏。
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView == null) {
            return;
        }
        // 延迟 100ms 注入，等 WebView 完成自身布局尺寸更新
        webView.postDelayed(new Runnable() {
            @Override
            public void run() {
                softEvaluate(
                    "(function(){try{window.dispatchEvent(new Event('resize'))}catch(e){}})()"
                );
            }
                }, 100);
        }

        /** 把致命错误显示在屏幕上（而非静默闪退），方便用户/开发者看到真实原因 */
        private void showFatal(String msg) {
            try {
                // v1.18.0：原生弹窗跟随游戏主题（felt/ivory/midnight），不再用系统默认白底
                ThemedDialog.build(MainActivity.this)
                    .title("奥特曼的台球")
                    .message(msg)
                    .cancelable(false)
                    .positive("确定",
                        new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int w) {
                                d.dismiss();
                            }
                        })
                    .show();
            } catch (Throwable ignored) {
                android.util.Log.e("BilliardsFatal", msg);
            }
        }
    }
