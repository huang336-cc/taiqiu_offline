package com.tailuge.billiards.cn;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.JavascriptInterface;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * v2.0.36：页面导出文本文件的原生保存桥（页面侧 window.__save）。
 *
 * 为什么需要它：
 *   安卓 WebView 默认没有 DownloadListener，页面里 `Blob + <a download>` 的下载
 *   会被静默吞掉 —— 用户点「导出」感觉毫无反应，也不知道文件去了哪里。
 *   这里把文本直接写入系统公共「下载」目录（Android 10+ 走 MediaStore.Downloads，
 *   无需存储权限；更老版本回退到应用专属下载目录），并把可读路径返回给页面提示。
 */
public class FileBridge {
    private final Context ctx;

    public FileBridge(Context c) {
        this.ctx = c;
    }

    @JavascriptInterface
    public String saveText(String filename, String content, String mime) {
        try {
            String name = filename == null ? "" : filename.trim();
            if (name.length() == 0) name = "export.json";
            name = name.replace('/', '_').replace('\\', '_').replace("..", "_");
            String type = (mime == null || mime.length() == 0) ? "application/json" : mime;
            byte[] bytes = content == null ? new byte[0] : content.getBytes("UTF-8");

            // Android 10（API 29）+：MediaStore.Downloads 写入公共下载目录，无需权限。
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    Class<?> downloads = Class.forName("android.provider.MediaStore$Downloads");
                    Uri collection = (Uri) downloads.getField("EXTERNAL_CONTENT_URI").get(null);
                    ContentValues cv = new ContentValues();
                    cv.put("_display_name", name);
                    cv.put("mime_type", type);
                    cv.put("relative_path", "Download/" + "奥特曼的台球");
                    Uri item = ctx.getContentResolver().insert(collection, cv);
                    if (item != null) {
                        OutputStream os = ctx.getContentResolver().openOutputStream(item);
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                            os.close();
                            return "OK|系统「下载」/奥特曼的台球";
                        }
                        ctx.getContentResolver().delete(item, null, null);
                    }
                } catch (Throwable ignored) {
                    // 某些定制 ROM 不支持 Downloads 集合，继续走文件目录兜底
                }
            }

            // 旧系统 / 兜底：优先公共下载目录，失败再退应用专属下载目录。
            File dir = null;
            try {
                File pub = Environment.getExternalStoragePublicDirectory("Download");
                if (pub != null) {
                    if (!pub.exists()) pub.mkdirs();
                    dir = pub;
                }
            } catch (Throwable ignored) {
                dir = null;
            }
            try {
                if (dir != null) {
                    File f = new File(dir, name);
                    FileOutputStream fos = new FileOutputStream(f);
                    fos.write(bytes);
                    fos.flush();
                    fos.close();
                    return "OK|系统「下载」";
                }
            } catch (Throwable ignored) {
                // 无存储权限时回退到应用专属目录
            }
            File appDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (appDir == null) appDir = new File(ctx.getFilesDir(), "exports");
            if (!appDir.exists()) appDir.mkdirs();
            File f = new File(appDir, name);
            FileOutputStream fos = new FileOutputStream(f);
            fos.write(bytes);
            fos.flush();
            fos.close();
            return "OK|应用下载目录（" + appDir.getAbsolutePath() + "）";
        } catch (Throwable t) {
            return "ERR|" + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
        }
    }
}
