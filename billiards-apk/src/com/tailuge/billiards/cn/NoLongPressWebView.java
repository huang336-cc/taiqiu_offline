package com.tailuge.billiards.cn;

import android.content.Context;
import android.util.AttributeSet;
import android.view.ActionMode;
import android.webkit.WebView;

/**
 * 禁用 Android WebView 原生长按菜单（「图片识别」/ Lens / 复制 / 保存图片）。
 *
 * 背景（v1.23.46）：
 *   页面 JS 里已经拦了 contextmenu / selectstart / dragstart 并加了
 *   user-select:none / -webkit-touch-callout:none，但真机上长按球台仍会弹
 *   系统自带的「图片识别」浮层。原因是这类菜单由 WebView 原生层通过
 *   ActionMode 浮层弹出，根本不走 DOM 事件，前端 preventDefault 管不到。
 *
 * 处理：覆写 startActionMode 直接返回 null，从根上让原生菜单弹不出来。
 *   - 球台 / 按钮 / 背景长按：不再弹任何菜单 ✓
 *   - 输入框：仍可正常点击、光标定位、键盘打字 ✓
 *   - 代价：输入框长按「粘贴/全选」菜单也没有了（这版只用键盘直接输入 IP，
 *     影响可接受；若以后需要恢复输入长按，可在 startActionMode 里判断焦点
 *     是否落在输入框再决定放不放行）。
 */
public class NoLongPressWebView extends WebView {

    public NoLongPressWebView(Context context) {
        super(context);
    }

    public NoLongPressWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback) {
        return null;
    }

    // 注意：本机精简版 android.jar 未声明双参数重载，不能加 @Override，
    // 否则 javac 报 "method does not override"。真机框架里有该方法，ART 会
    // 按签名正确分派到这个覆写（与 MainActivity.onRenderProcessGone 同理）。
    public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        return null;
    }
}
