package com.tailuge.billiards.cn;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 覆盖安装完成广播（v1.23.2）。
 *
 * 系统在新包替换成功后，会向被更新的应用发送 ACTION_MY_PACKAGE_REPLACED。
 * 此时新进程版本号已经是新版，说明安装成功 —— 把之前下载的 APK 删掉，
 * 避免私有目录里一直留着十几 MB 的安装包。
 *
 * 为什么还要 HotUpdater.onResume 再判一次：
 *   部分 ROM 在升级瞬间直接杀进程、不派发该广播，或者用户装完没点「打开」，
 *   广播到达时应用已被冻结。下次启动 onResume 的版本比对是兜底，二者互补。
 */
public class InstallResultReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
        try {
            ApkInstaller.cleanupAfterUpdate(context.getApplicationContext());
            // v1.23.5：新包已生效，旧内容层立即作废，避免「当前版本」停在旧版
            HotUpdater.resetContentIfShellChanged(context.getApplicationContext());
        } catch (Throwable ignored) {
        }
    }
}
