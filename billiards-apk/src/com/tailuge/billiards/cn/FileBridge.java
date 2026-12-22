package com.tailuge.billiards.cn;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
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

    /**
     * v2.2.1：一键打开「保存回放目录」——即导出回放文件所在的
     * 系统「下载」/奥特曼的台球（见 saveText 的 relative_path）。
     *
     * 无法直接把 MediaStore 集合当作可浏览文件夹打开（没有对应 Uri），
     * 所以用系统文件管理器（DocumentsUI）定位到 Download/奥特曼的台球：
     *   · Android 8+（API 26+）：ACTION_OPEN_DOCUMENT + EXTRA_INITIAL_URI 直接
     *     定位到该子目录，用户一目了然；
     *   · 更老系统：退回 ACTION_OPEN_DOCUMENT 让用户从「下载」进。
     * 页面侧调用 window.__save.openFolder()，返回 "OK" 或 "ERR|原因"。
     */
    /**
     * v2.3.3：用系统标准 DocumentsContract.buildDocumentUri 构造 document URI，
     * 避免手写 Uri.encode 的编码差异（部分 DocumentsUI 无法据此定位到目录）。
     * 精简 SDK stub 无 DocumentsContract，用反射调用；失败则用 Uri.Builder 兜底。
     */
    private Uri buildDocumentUri(String authority, String docId) {
        try {
            Class<?> dc = Class.forName("android.provider.DocumentsContract");
            java.lang.reflect.Method m = dc.getMethod("buildDocumentUri", String.class, String.class);
            return (Uri) m.invoke(null, authority, docId);
        } catch (Throwable ignored) {
            return new Uri.Builder()
                    .scheme("content")
                    .authority(authority)
                    .appendPath("document")
                    .appendPath(docId)
                    .build();
        }
    }

    /**
     * v2.3.2：判断「Download/奥特曼的台球」目录是否已有回放文件。
     * 若还没有导出过（目录未生成），initial URI 指向它会被 DocumentsUI 忽略，
     * 此时应退到 Download 根目录，至少让用户能手动进入子目录。
     */
    private boolean replayDirExists() {
        try {
            Class<?> downloads = Class.forName("android.provider.MediaStore$Downloads");
            Uri collection = (Uri) downloads.getField("EXTERNAL_CONTENT_URI").get(null);
            android.database.Cursor c = ctx.getContentResolver().query(
                    collection,
                    new String[]{"_id"},
                    "relative_path=?",
                    new String[]{"Download/" + "奥特曼的台球"},
                    null);
            boolean exists = c != null && c.getCount() > 0;
            if (c != null) c.close();
            return exists;
        } catch (Throwable ignored) {
            // 查询失败（ROM 不支持过滤等）时按「存在」处理，仍尝试精确定位。
            return true;
        }
    }

    /**
     * v2.3.5：回放目录一键直达系统文件管理器（恢复被 v2.3.4 去掉的跳转行为）。
     *
     * 为什么之前几次跳转「停在默认根目录」：
     *   ① openFolder() 用 replayDirExists() 的 relative_path 过滤判断目录是否存在，
     *      部分 ROM 的 MediaStore 不支持该过滤 → 误判为不存在 → docId 退化到
     *      "primary:Download"（根目录），用户看到的就是停在根目录。
     *   ② 直接 startActivity(ACTION_VIEW) 时小米 HyperOS 会用自带「文件管理」静默
     *      接管，且忽略 document URI 里的路径参数 → 停根目录、无从选择。
     *
     * v2.3.6 根因修复（真机视频确认：点按钮黑屏后退回发送面板）：
     *   v2.3.5 给一个「本 App 并不拥有」的 content://externalstorage URI 加了
     *   FLAG_GRANT_PREFIX_URI_PERMISSION(0x800000)，HyperOS 直接抛 SecurityException，
     *   整个方法被 catch → 返回 ERR → 前端退回 App 内发送面板。且 EXTRA_ALTERNATE_INTENTS
     *   的 chooser 组合在 HyperOS 上兼容不佳。
     *   v2.3.6 改为：
     *   · 去掉所有 FLAG_GRANT_*（我们没有资格授予别人的 content URI）；
     *   · 主通道用 file:// 目录 + resource/folder —— 国内 ROM 自带文件管理器原生支持，
     *     且 MIME 是文件夹类型，chooser 里只会出现文件管理器，不会混入微信等分享应用；
     *   · 三重通道各自独立 try-catch，任一成功即返回 OK，全失败才回 ERR 让前端兜底。
     */
    @JavascriptInterface
    public String openArchiveFolder() {
        boolean orientationPrepared = false;
        try {
            if (ctx instanceof MainActivity) {
                ((MainActivity) ctx).prepareFileManagerOrientation();
                orientationPrepared = true;
            }
            // Android 7+ 禁止跨应用传 file://，关闭「死亡警告」以便把 file:// 目录
            // 交给国内 ROM 的文件管理器（仅绕过 StrictMode 抛异常，不改变语义）。
            try {
                Class<?> sm = Class.forName("android.os.StrictMode");
                sm.getMethod("disableDeathOnFileUriExposure").invoke(null);
            } catch (Throwable ignored) {
            }

            File pub = null;
            try {
                pub = Environment.getExternalStoragePublicDirectory("Download");
            } catch (Throwable ignored) {
            }
            File dir = null;
            if (pub != null) {
                dir = new File(pub, "奥特曼的台球");
                if (!dir.exists() || !dir.isDirectory()) dir = pub; // 目录未生成则退到 Download
            }

            // 通道 1（首选）：file:// 目录 + resource/folder + chooser。
            // 文件夹 MIME → chooser 只列文件管理器，不会被分享类应用接管。
            if (dir != null) {
                try {
                    Intent i = new Intent("android.intent.action.VIEW");
                    i.setDataAndType(Uri.fromFile(dir), "resource/folder");
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    Intent ch = Intent.createChooser(i, "选择文件管理器打开存档目录");
                    ch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(ch);
                    return "OK";
                } catch (Throwable ignored) {
                }
            }

            // 通道 2：显式指定小米/国内文件管理器包名，跳过 chooser 一步直达。
            if (dir != null) {
                String[] pkgs = {"com.android.filemanager", "com.miui.filemanager", "com.android.documentsui"};
                for (String pkg : pkgs) {
                    try {
                        Intent i = new Intent("android.intent.action.VIEW");
                        i.setDataAndType(Uri.fromFile(dir), "resource/folder");
                        i.setPackage(pkg);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(i);
                        return "OK";
                    } catch (Throwable ignored) {
                    }
                }
            }

            // 通道 3：AOSP SAF document URI（DocumentsUI 可精确定位）。
            // 关键：不加任何 FLAG_GRANT_* —— 我们不拥有该 URI，强行授权会抛 SecurityException。
            try {
                Intent i = new Intent("android.intent.action.VIEW");
                i.setDataAndType(exactArchiveDirUri(), "vnd.android.document/directory");
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return "OK";
            } catch (Throwable ignored) {
            }

            // 全失败：恢复横屏，返回 ERR 让前端兜底到 App 内列表。
            if (orientationPrepared && ctx instanceof MainActivity) {
                ((MainActivity) ctx).restoreFileManagerOrientation();
            }
            return "ERR|没有可打开目录的应用";
        } catch (Throwable t) {
            if (orientationPrepared && ctx instanceof MainActivity) {
                ((MainActivity) ctx).restoreFileManagerOrientation();
            }
            return "ERR|" + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
        }
    }

    /**
     * 精确构造「Download/奥特曼的台球」的 document URI。
     * 手动编码，确保 ':'→%3A、'/'→%2F、中文→UTF-8 百分号，规避不同 ROM 的
     * DocumentsContract.buildDocumentUri / Uri.encode 行为差异。
     */
    private Uri exactArchiveDirUri() {
        String cn;
        try {
            cn = java.net.URLEncoder.encode("奥特曼的台球", "UTF-8");
        } catch (Throwable e) {
            cn = "奥特曼的台球";
        }
        String raw = "content://com.android.externalstorage.documents/document/primary%3ADownload%2F" + cn;
        return Uri.parse(raw);
    }

    @JavascriptInterface
    public String openFolder() {
        // v2.3.1：Manifest 全局锁 sensorLandscape，系统文件管理器（DocumentsUI）
        // 会被一起锁在横屏，列表被压扁、无法竖屏 —— 与「导入回放」按钮的表现不一致。
        // 复用 MainActivity 已有的竖屏切换机制：打开前临时切竖屏，返回时由
        // MainActivity.onResume() 兜底恢复横屏；打开失败则立即恢复，避免卡在竖屏。
        boolean orientationPrepared = false;
        try {
            if (ctx instanceof MainActivity) {
                ((MainActivity) ctx).prepareFileManagerOrientation();
                orientationPrepared = true;
            }
            // v2.3.3 根因修复：用户要的是「点一下直接进入存档目录浏览」，不是再选一次目录。
            // ACTION_OPEN_DOCUMENT(_TREE) 都是选择器，必须用户二次确认，且指向目录时
            // EXTRA_INITIAL_URI 常被 DocumentsUI 忽略。正确做法：ACTION_VIEW + document URI
            // + vnd.android.document/directory（DocumentsContract.Document.MIME_TYPE_DIR），
            // 系统「文件」应用（DocumentsUI）会直接进入该目录浏览，一步到位。
            String authority = "com.android.externalstorage.documents";
            String docId = replayDirExists()
                    ? "primary:Download/" + "奥特曼的台球"
                    : "primary:Download";
            Intent intent = new Intent("android.intent.action.VIEW");
            intent.setDataAndType(buildDocumentUri(authority, docId), "vnd.android.document/directory");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // 精简 SDK stub 无 FLAG_GRANT_PREFIX_URI_PERMISSION 常量，内联其标准值 0x800000
            // （授予该 URI 前缀下所有文档的读权限，便于文件管理器浏览目录内容）。
            intent.addFlags(0x800000);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                ctx.startActivity(intent);
            } catch (Throwable noViewer) {
                // 无应用能处理目录 VIEW（如未装 DocumentsUI）→ 退回通用文件选择器，
                // 至少让用户能手动找到目录，而不是完全没反应。
                Intent fallback = new Intent("android.intent.action.OPEN_DOCUMENT");
                fallback.addCategory("android.intent.category.OPENABLE");
                fallback.setType("*/*");
                fallback.putExtra("android.provider.extra.INITIAL_URI",
                        buildDocumentUri(authority, docId));
                fallback.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
            }
            return "OK";
        } catch (Throwable t) {
            if (orientationPrepared && ctx instanceof MainActivity) {
                ((MainActivity) ctx).restoreFileManagerOrientation();
            }
            return "ERR|" + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
        }
    }

    /**
     * v2.3.4：列出「下载/奥特曼的台球」存档目录里的回放文件。
     *
     * 为什么不再用 openFolder() 跳系统文件管理器：
     *   小米 HyperOS 的「安全访问」会把 ACTION_OPEN_DOCUMENT / _TREE / VIEW 目录
     *   全部接管成自己的选择器，并忽略 EXTRA_INITIAL_URI —— 用户三次反馈「只打开
     *   文件管理、停在默认根目录」。这是 ROM 级限制，换 Intent 参数无法绕过。
     *   改为在 App 内直接列出文件（MediaStore.Downloads 查询），点文件即可分享，
     *   一步到位，符合「直接发送、省得自己翻目录」。
     *
     * 返回 JSON 数组：[{"n":文件名,"u":contentUri,"s":字节,"d":毫秒时间戳}, ...]
     * 只列本游戏导出的回放（文件名以「奥特曼的台球_」开头、后缀 .bcr/.json）。
     * 查询 MediaStore.Downloads 不需要存储权限（这些文件正是本 App 通过 saveText
     * 写进去的）。编译期精简 stub 无 MediaStore$Downloads，用反射取集合 URI。
     */
    @JavascriptInterface
    public String listReplayFiles() {
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        try {
            Class<?> downloads = Class.forName("android.provider.MediaStore$Downloads");
            Uri collection = (Uri) downloads.getField("EXTERNAL_CONTENT_URI").get(null);
            String[] proj = {"_id", "_display_name", "_size", "date_added"};
            android.database.Cursor c = ctx.getContentResolver().query(
                    collection, proj, null, null, "date_added DESC");
            if (c != null) {
                int iId = c.getColumnIndex("_id");
                int iName = c.getColumnIndex("_display_name");
                int iSize = c.getColumnIndex("_size");
                int iDate = c.getColumnIndex("date_added");
                while (c.moveToNext()) {
                    String name = iName >= 0 ? c.getString(iName) : "";
                    if (name == null || !isReplayFileName(name)) continue;
                    long id = iId >= 0 ? c.getLong(iId) : -1;
                    if (id < 0) continue;
                    long size = iSize >= 0 ? c.getLong(iSize) : 0;
                    long date = iDate >= 0 ? c.getLong(iDate) : 0;
                    String uri = collection.toString() + "/" + id;
                    if (!first) sb.append(",");
                    first = false;
                    sb.append("{\"n\":\"").append(jsonEsc(name))
                      .append("\",\"u\":\"").append(uri)
                      .append("\",\"s\":").append(size)
                      .append(",\"d\":").append(date).append("}");
                }
                c.close();
            }
        } catch (Throwable ignored) {
            // 查询失败返回空数组，页面侧给出「到系统下载目录查看」的兜底提示。
        }
        sb.append("]");
        return sb.toString();
    }

    /** 仅本游戏导出的回放文件：奥特曼的台球_*.bcr / 奥特曼的台球_*.json */
    private boolean isReplayFileName(String name) {
        if (!name.startsWith("奥特曼的台球_")) return false;
        String lower = name.toLowerCase();
        return lower.endsWith(".bcr") || lower.endsWith(".json");
    }

    /** JSON 字符串转义（文件名可能含引号/反斜杠/控制字符） */
    private String jsonEsc(String s) {
        if (s == null) return "";
        StringBuilder o = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '"' || ch == '\\') o.append('\\').append(ch);
            else if (ch == '\n') o.append("\\n");
            else if (ch == '\r') o.append("\\r");
            else if (ch == '\t') o.append("\\t");
            else if (ch < 0x20) o.append(String.format("\\u%04x", (int) ch));
            else o.append(ch);
        }
        return o.toString();
    }

    /**
     * v2.3.4：把一个存档回放文件通过系统分享面板发出去。
     * 用 ACTION_SEND + content URI + FLAG_GRANT_READ_URI_PERMISSION，
     * 可发到微信/QQ/邮件等任意支持接收的目标，一步到位。
     */
    @JavascriptInterface
    public String shareReplayFile(String uri) {
        try {
            Uri u = Uri.parse(uri);
            Intent send = new Intent("android.intent.action.SEND");
            send.setType("application/octet-stream");
            send.putExtra("android.intent.extra.STREAM", u);
            send.addFlags(0x00000001); // Intent.FLAG_GRANT_READ_URI_PERMISSION
            Intent chooser = Intent.createChooser(send, "发送回放文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);
            return "OK";
        } catch (Throwable t) {
            return "ERR|" + (t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
        }
    }
}
