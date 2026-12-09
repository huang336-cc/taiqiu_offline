package com.tailuge.billiards.cn;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.graphics.PorterDuff;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * 主题化原生弹窗（v1.18.3 重写）。
 *
 * 【为什么重写】v1.18.2 及之前用系统 AlertDialog 默认布局，再事后分头给
 * window 背景、标题、正文、按钮上色。这套做法有两个反复复发的 bug：
 *   1. **对比色错配**：系统 contentPanel 自带深色/白色底，事后只改了 window
 *      背景与 TextView 文字色，两者在不同层级，某些主题/系统下正文区仍是
 *      系统深色底 + 象牙主题的深色字（黑底黑字，见 v1.18.2 用户截图）。
 *   2. **尺寸不可控**：系统默认布局把弹窗撑得几乎占满屏幕。
 *
 * v1.18.3 改为【完全自绘】：不再用系统 title/message/button，整块内容视图
 * 由 LinearLayout 纯代码构造，背景与标题/正文/按钮文字色全部来自【同一个
 * Palette 对象】，从根上杜绝"背景和文字不同源"的对比色 bug；宽度用 dp 上限
 * 锁死（小弹窗），正文区可滚动，按钮主次分明（主按钮整行 + 次按钮并排）。
 *
 * 主题来源：JS 侧在切换/加载主题时经 window.__upd.setTheme(t) 上报，持久化到
 * SharedPreferences；Java 弹窗时读取。启动早期（JS 尚未上报）用上次持久化的值，
 * 进程首次启动兜底 ivory（与 JS 默认一致）。
 */
public final class ThemedDialog {
    private static final String PREF = "ui_prefs";
    private static final String KEY_THEME = "ui_theme";

    /**
     * 五套主题色板（v1.23.11：补齐 mist / abyss）。每一套的 bg 与 text/title/btnInk
     * 是【成对设计】的：浅底必配深字、深底必配浅字。自绘时全部取自同一对象，
     * 不可能错配。色值取自 dist/css/theme-tokens.css 的 --ui-panel-* / --ui-btn-*。
     */
    private static final class Palette {
        final int bgTop, bgBottom, border, title, text, sub, btnBg, btnInk;

        Palette(int bgTop, int bgBottom, int border, int title, int text, int sub, int btnBg, int btnInk) {
            this.bgTop = bgTop;
            this.bgBottom = bgBottom;
            this.border = border;
            this.title = title;
            this.text = text;
            this.sub = sub;
            this.btnBg = btnBg;
            this.btnInk = btnInk;
        }
    }

    private static Palette paletteFor(String theme) {
        if ("felt".equals(theme)) {
            // 墨绿绒：深绿底 + 黄铜金边 + 象牙字（深底浅字）
            return new Palette(
                    0xFF0D211B, 0xFF0A1915, 0xFFC99C4A,
                    0xFFF2E0AE, 0xFFF3EDE0, 0xFFCBD5CD,
                    0xFFD9B264, 0xFF211806);
        }
        if ("midnight".equals(theme)) {
            // 霓虹夜：紫黑底 + 电光紫边 + 亮紫字（深底浅字）
            return new Palette(
                    0xFF0D0C20, 0xFF090918, 0xFF7E63F5,
                    0xFFC9B8FF, 0xFFF0EEFF, 0xFFC8C3EA,
                    0xFF8B72FF, 0xFF0C0618);
        }
        if ("mist".equals(theme)) {
            // 雾霭青灰：青灰白底 + 青石边 + 深墨字（浅底深字）
            // 取自 theme-tokens.css mist 段：panel #fafcfa/#eff3ef，border #4a7568，
            // title #31554b，text #1a2320，sub #46524e，btn #4a7568/ink #f8fbf9
            return new Palette(
                    0xFFFAFCFA, 0xFFEFF3EF, 0xFF4A7568,
                    0xFF31554B, 0xFF1A2320, 0xFF46524E,
                    0xFF4A7568, 0xFFF8FBF9);
        }
        if ("abyss".equals(theme)) {
            // 深海靛蓝：深蓝底 + 钢青边 + 冰蓝字（深底浅字）
            // 取自 theme-tokens.css abyss 段：panel #0d1724/#0a121d，border #4f8fd0，
            // title #9cc3e6，text #e9eef6，sub #b9c6d8，btn #4f8fd0/ink #07121f
            return new Palette(
                    0xFF0D1724, 0xFF0A121D, 0xFF4F8FD0,
                    0xFF9CC3E6, 0xFFE9EEF6, 0xFFB9C6D8,
                    0xFF4F8FD0, 0xFF07121F);
        }
        // ivory 象牙纸（默认兜底）：象牙底 + 墨字 + 黄铜（浅底深字）
        return new Palette(
                0xFFFFFDF7, 0xFFF4EEE2, 0xFF8C6822,
                0xFF6A4E15, 0xFF191D1A, 0xFF3B453F,
                0xFF8C6822, 0xFFFFFDF7);
    }

    /** JS 上报当前主题后调用；持久化以便启动早期弹窗也能用对主题。 */
    public static void saveTheme(Context c, String theme) {
        if (theme == null) return;
        String t = "felt".equals(theme) || "midnight".equals(theme) || "ivory".equals(theme)
                || "mist".equals(theme) || "abyss".equals(theme)
                ? theme : "ivory";
        try {
            c.getSharedPreferences(PREF, Context.MODE_PRIVATE)
                    .edit().putString(KEY_THEME, t).apply();
        } catch (Throwable ignored) {
        }
    }

    private static String currentTheme(Context c) {
        try {
            String t = c.getSharedPreferences(PREF, Context.MODE_PRIVATE)
                    .getString(KEY_THEME, "ivory");
            return t == null ? "ivory" : t;
        } catch (Throwable ignored) {
            return "ivory";
        }
    }

    public static Builder build(Activity act) {
        return new Builder(act);
    }

    /**
     * v1.23.2：带进度条的主题化弹窗（下载新版安装包用）。
     *
     * 为什么不用系统 ProgressDialog：本应用的主题是 Theme.NoTitleBar.Fullscreen，
     * ProgressDialog 会继承该主题，在部分 ROM 上被撑成整屏；而且系统默认底色与
     * 游戏主题割裂，违反「原生弹窗一律自绘」的约束。这里沿用同一套 Palette 自绘。
     */
    public static ProgressHandle progress(Activity act, String title, String message) {
        final Palette p = paletteFor(currentTheme(act));

        LinearLayout root = new LinearLayout(act);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM, new int[]{p.bgTop, p.bgBottom});
        bg.setCornerRadius(dp(act, 14));
        bg.setStroke(Math.max(2, dp(act, 2)), p.border);
        root.setBackgroundDrawable(bg);
        int pad = dp(act, 20);
        root.setPadding(pad, dp(act, 16), pad, dp(act, 18));

        if (title != null && title.length() > 0) {
            TextView tv = new TextView(act);
            tv.setText(title);
            tv.setTextColor(p.title);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 19);
            tv.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
            tv.setGravity(Gravity.CENTER);
            tv.setPadding(0, 0, 0, dp(act, 10));
            root.addView(tv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }

        final TextView msg = new TextView(act);
        msg.setText(message == null ? "" : message);
        msg.setTextColor(p.text);
        msg.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15);
        msg.setLineSpacing(dp(act, 4), 1f);
        msg.setPadding(0, 0, 0, dp(act, 14));
        root.addView(msg, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        ProgressBar bar = new ProgressBar(act, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgress(0);
        try {
            bar.getProgressDrawable().setColorFilter(p.btnBg, PorterDuff.Mode.SRC_IN);
        } catch (Throwable ignored) {
        }
        root.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(act, 8)));

        AlertDialog.Builder b = new AlertDialog.Builder(act);
        b.setView(root);
        b.setCancelable(false);
        final AlertDialog d = b.create();
        d.setOnShowListener(new DialogInterface.OnShowListener() {
            @Override
            public void onShow(DialogInterface dialog) {
                styleWindow(d, p, act, root);
            }
        });
        d.show();
        return new ProgressHandle(d, msg, bar);
    }

    /** 进度弹窗句柄：更新进度 / 文案 / 关闭，全部在主线程调用 */
    public static final class ProgressHandle {
        private final AlertDialog dialog;
        private final TextView message;
        private final ProgressBar bar;

        ProgressHandle(AlertDialog d, TextView m, ProgressBar b) {
            this.dialog = d;
            this.message = m;
            this.bar = b;
        }

        public void update(int pct, String text) {
            try {
                bar.setProgress(Math.max(0, Math.min(100, pct)));
                if (text != null) message.setText(text);
            } catch (Throwable ignored) {
            }
        }

        public void dismiss() {
            try {
                dialog.dismiss();
            } catch (Throwable ignored) {
            }
        }
    }

    /** 链式构造一个主题化弹窗（API 与旧版一致，调用点无需改动）。 */
    public static final class Builder {
        private final Activity act;
        private String title;
        private String message;
        private boolean cancelable = true;
        private String posText, negText, neuText;
        private DialogInterface.OnClickListener pos, neg, neu;

        private Builder(Activity act) {
            this.act = act;
        }

        public Builder title(String t) { this.title = t; return this; }
        public Builder message(String m) { this.message = m; return this; }
        public Builder cancelable(boolean c) { this.cancelable = c; return this; }
        public Builder positive(String t, DialogInterface.OnClickListener l) { this.posText = t; this.pos = l; return this; }
        public Builder negative(String t, DialogInterface.OnClickListener l) { this.negText = t; this.neg = l; return this; }
        public Builder neutral(String t, DialogInterface.OnClickListener l) { this.neuText = t; this.neu = l; return this; }

        public AlertDialog show() {
            final Palette p = paletteFor(currentTheme(act));
            final AlertDialog[] holder = new AlertDialog[1];

            View content = buildContent(act, p, title, message, holder,
                    posText, pos, negText, neg, neuText, neu);

            AlertDialog.Builder b = new AlertDialog.Builder(act);
            b.setView(content);                 // 完全自绘：不用系统 title/message/button
            b.setCancelable(cancelable);
            final AlertDialog d = b.create();
            holder[0] = d;                      // 按钮回调里要 dismiss
            d.setOnShowListener(new DialogInterface.OnShowListener() {
                @Override
                public void onShow(DialogInterface dialog) {
                    styleWindow(d, p, act, content);
                }
            });
            d.show();
            return d;
        }
    }

    /**
     * 纯代码构造弹窗内容视图。背景渐变、标题色、正文色、按钮色全部取自【同一 p】。
     * 结构（自上而下）：标题 → 可滚动正文 → 主按钮整行 → 次按钮并排一行。
     */
    private static View buildContent(final Activity act, final Palette p,
                                     String title, String message, final AlertDialog[] holder,
                                     String posText, final DialogInterface.OnClickListener pos,
                                     String negText, final DialogInterface.OnClickListener neg,
                                     String neuText, final DialogInterface.OnClickListener neu) {
        LinearLayout root = new LinearLayout(act);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM, new int[]{p.bgTop, p.bgBottom});
        bg.setCornerRadius(dp(act, 14));
        bg.setStroke(Math.max(2, dp(act, 2)), p.border);
        root.setBackgroundDrawable(bg);
        int pad = dp(act, 20);
        root.setPadding(pad, dp(act, 16), pad, dp(act, 12));

        if (title != null && title.length() > 0) {
            TextView tv = new TextView(act);
            tv.setText(title);
            tv.setTextColor(p.title);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 19);
            tv.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
            tv.setGravity(Gravity.CENTER);
            tv.setPadding(0, 0, 0, dp(act, 10));
            root.addView(tv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }

        if (message != null && message.length() > 0) {
            ScrollView sv = new ScrollView(act);
            sv.setVerticalScrollBarEnabled(true);
            TextView tv = new TextView(act);
            tv.setText(message);
            tv.setTextColor(p.text);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15);
            tv.setLineSpacing(dp(act, 4), 1f);
            tv.setPadding(0, 0, 0, dp(act, 4));
            sv.addView(tv, new ScrollView.LayoutParams(
                    ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
            LinearLayout.LayoutParams svLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            svLp.weight = 1f;
            svLp.bottomMargin = dp(act, 14);
            root.addView(sv, svLp);
        }

        // 主按钮：整行实心强调
        if (posText != null) {
            Button primary = makeButton(act, p, posText, true);
            primary.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dismiss(holder);
                    if (pos != null) pos.onClick(holder[0], DialogInterface.BUTTON_POSITIVE);
                }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(act, 46));
            lp.bottomMargin = dp(act, 8);
            root.addView(primary, lp);
        }

        // 次按钮：并排一行，描边幽灵
        boolean hasNeg = negText != null;
        boolean hasNeu = neuText != null;
        if (hasNeg || hasNeu) {
            LinearLayout row = new LinearLayout(act);
            row.setOrientation(LinearLayout.HORIZONTAL);
            if (hasNeg) {
                Button b = makeButton(act, p, negText, false);
                b.setOnClickListener(click(holder, neg, DialogInterface.BUTTON_NEGATIVE));
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(act, 44), 1f);
                lp.rightMargin = hasNeu ? dp(act, 6) : 0;
                row.addView(b, lp);
            }
            if (hasNeu) {
                Button b = makeButton(act, p, neuText, false);
                b.setOnClickListener(click(holder, neu, DialogInterface.BUTTON_NEUTRAL));
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(act, 44), 1f);
                lp.leftMargin = hasNeg ? dp(act, 6) : 0;
                row.addView(b, lp);
            }
            root.addView(row, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }

        return root;
    }

    private static View.OnClickListener click(final AlertDialog[] holder,
                                              final DialogInterface.OnClickListener l,
                                              final int which) {
        return new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                dismiss(holder);
                if (l != null) l.onClick(holder[0], which);
            }
        };
    }

    private static void dismiss(AlertDialog[] holder) {
        try {
            if (holder[0] != null) holder[0].dismiss();
        } catch (Throwable ignored) {
        }
    }

    private static Button makeButton(Activity act, Palette p, String text, boolean primary) {
        Button btn = new Button(act);
        btn.setText(text);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15);
        btn.setAllCaps(false);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(act, 8));
        if (primary) {
            gd.setColor(p.btnBg);
            btn.setTextColor(p.btnInk);
            btn.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        } else {
            gd.setColor(0x00000000);
            gd.setStroke(Math.max(1, dp(act, 1)), p.btnBg);
            btn.setTextColor(p.btnBg);
        }
        btn.setBackgroundDrawable(gd);
        return btn;
    }

    /**
     * 窗口层：背景透明（内容视图自己画底，避免系统 contentPanel 再垫一层深色），
     * 宽度锁死为小弹窗（min(340dp, 屏宽 86%)），高度按内容自适应。
     *
     * v1.18.4 去黑边：AlertDialog 默认在 decor/content/contentPanel 各层带
     * 深色背景 + elevation 投影 + 内边距，即使 window 背景透明，这些祖先层仍会
     * 在自绘卡片四周透出一圈黑边（右下更粗是投影）。这里在 show 之后把内容视图
     * 的所有祖先容器背景清空、padding 归零，并反射把各层 elevation 置零，从根上
     * 消除黑边。三层防护全部 try/catch，任何一层不支持都不影响弹窗正常显示。
     */
    private static void styleWindow(AlertDialog d, Palette p, Context c, View content) {
        try {
            Window w = d.getWindow();
            if (w == null) return;
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0x00000000));
            WindowManager.LayoutParams lp = w.getAttributes();
            int screenW = c.getResources().getDisplayMetrics().widthPixels;
            int width = Math.min(dp(c, 340), (int) (screenW * 0.86f));
            w.setLayout(width, WindowManager.LayoutParams.WRAP_CONTENT);
            // 部分 ROM 上 onCreate 阶段 setLayout 不生效，show 后按 flag 再刷一次
            lp.width = width;
            lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
            w.setAttributes(lp);
        } catch (Throwable ignored) {
        }
        // 去黑边核心：清理内容视图的所有祖先容器
        stripAncestorChrome(content);
    }

    /**
     * 沿 content 的祖先链向上，把每一层容器的背景置透明、padding 归零、
     * elevation 置零。AlertDialog 的 decor view / content / contentPanel 默认
     * 自带深色背景与投影，正是截图里卡片四周黑边的来源。
     * 反射调用 View.setElevation(float)（stub 里未声明），低版本不支持则跳过。
     */
    private static void stripAncestorChrome(View content) {
        if (content == null) return;
        try {
            ViewParent parent = content.getParent();
            int guard = 0;
            while (parent instanceof View && guard++ < 12) {
                View v = (View) parent;
                try {
                    v.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0x00000000));
                } catch (Throwable ignored) {
                }
                try {
                    v.setPadding(0, 0, 0, 0);
                } catch (Throwable ignored) {
                }
                try {
                    java.lang.reflect.Method m = View.class.getMethod("setElevation", float.class);
                    m.invoke(v, 0f);
                } catch (Throwable ignored) {
                }
                parent = v.getParent();
            }
        } catch (Throwable ignored) {
        }
    }

    private static int dp(Context c, int value) {
        return (int) (value * c.getResources().getDisplayMetrics().density + 0.5f);
    }
}
