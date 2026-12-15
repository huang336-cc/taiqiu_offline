package android.webkit;

import android.content.Intent;
import android.net.Uri;

/**
 * 编译期 stub：本机 android-34.jar 是 2011 年的精简旧包，WebChromeClient
 * 里没有 onShowFileChooser / FileChooserParams。这里补出真实设备运行时
 * （API 21+）的同签名方法，供 javac 解析，不进入 dex。
 */
public class WebChromeClient {
    public static class FileChooserParams {
        public Intent createIntent() { return null; }
        public boolean isCaptureEnabled() { return false; }
        public String[] getAcceptTypes() { return new String[0]; }
        public int getMode() { return 0; }
    }

    public boolean onConsoleMessage(ConsoleMessage cm) { return false; }

    public boolean onShowFileChooser(WebView view,
                                     ValueCallback<Uri[]> filePathCallback,
                                     FileChooserParams fileChooserParams) {
        return false;
    }
}
