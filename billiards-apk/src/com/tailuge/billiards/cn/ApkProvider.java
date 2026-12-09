package com.tailuge.billiards.cn;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/**
 * 安装包文件提供者（v1.23.2）。
 *
 * 为什么需要它：
 *   Android 7.0（API 24）起禁止用 file:// URI 跨应用传递文件
 *   （FileUriExposedException），targetSdk 35 更是如此。要让系统安装器读到
 *   app 私有目录里的 APK，必须以 content:// + 临时读授权的方式交给它。
 *   本工程不引 androidx，所以不用 FileProvider，直接实现一个最小 ContentProvider。
 *
 * 安全边界：
 *   · exported=false：其它应用无法主动访问；
 *   · 只有 filesDir/ota/apk/ 下的单层文件名可读，路径穿越（../、含 /）一律拒绝；
 *   · 启动安装时通过 FLAG_GRANT_READ_URI_PERMISSION 临时授权给系统安装器，
 *     授权随这次 Activity 启动生效，不会被其它应用利用。
 */
public class ApkProvider extends ContentProvider {

    public static final String AUTHORITY = "com.tailuge.billiards.cn.apk";

    /** APK 存放目录：<filesDir>/ota/apk（与热更新目录同级，卸载即清理） */
    public static File dir(Context c) {
        return new File(new File(c.getFilesDir(), "ota"), "apk");
    }

    public static Uri uriFor(File f) {
        return new Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(f.getName())
                .build();
    }

    private File resolve(Uri uri) throws FileNotFoundException {
        if (uri == null) throw new FileNotFoundException("null uri");
        List<String> segs = uri.getPathSegments();
        if (segs == null || segs.size() != 1) {
            throw new FileNotFoundException("bad uri: " + uri);
        }
        String name = segs.get(0);
        if (name.length() == 0 || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0
                || name.contains("..")) {
            throw new FileNotFoundException("bad name: " + name);
        }
        File f = new File(dir(getContext()), name);
        if (!f.isFile()) throw new FileNotFoundException("not found: " + name);
        return f;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        try {
            File f = resolve(uri);
            String[] cols = projection;
            if (cols == null || cols.length == 0) {
                cols = new String[]{"_display_name", "_size"};
            }
            MatrixCursor c = new MatrixCursor(cols, 1);
            Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if ("_display_name".equals(cols[i])) row[i] = f.getName();
                else if ("_size".equals(cols[i])) row[i] = Long.valueOf(f.length());
                else row[i] = null;
            }
            c.addRow(row);
            return c;
        } catch (Throwable t) {
            return null;
        }
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = resolve(uri);
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("read-only provider");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("read-only provider");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("read-only provider");
    }
}
