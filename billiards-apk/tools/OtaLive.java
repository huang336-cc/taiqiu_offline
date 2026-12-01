import com.tailuge.billiards.cn.OtaCore;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 线上链路实测（开发工具，不进 APK）：
 * 用真实网关（https + 分享码鉴权）拉 update.json，再把「v1.14.3 的内置资源」
 * 当作本地基线，走一遍真实增量更新，最后核对落盘文件的 SHA-1。
 *
 * 运行：
 *   javac -d /tmp/ota-live-classes tools/OtaLive.java src/com/tailuge/billiards/cn/OtaCore.java
 *   java -cp /tmp/ota-live-classes OtaLive
 */
public class OtaLive {

    private static final String BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host/";
    private static final String SC = "I67DJCFW6E";

    public static void main(String[] args) throws Exception {
        String manifestUrl = OtaCore.withQuery(BASE + "update.json", SC, String.valueOf(System.currentTimeMillis()));
        System.out.println("拉取清单：" + manifestUrl);
        long t0 = System.currentTimeMillis();
        String json = OtaCore.httpGetString(manifestUrl, 10000, 20000);
        System.out.println("  ✓ " + json.length() + " 字节，" + (System.currentTimeMillis() - t0) + "ms");

        OtaCore.Manifest remote = OtaCore.parseManifest(json);
        System.out.println("  版本 " + remote.version + "，文件 " + remote.files.size()
                + "，全量 " + OtaCore.human(remote.totalBytes) + "，base=" + remote.base);
        if (!remote.valid()) throw new IllegalStateException("清单无效");

        // 用 v1.14.3 的内置资源当本地基线
        File localRoot = new File("/tmp/apk1143/assets/dist");
        if (!localRoot.isDirectory()) {
            throw new IllegalStateException("缺少 " + localRoot + "（先解包 v1.14.3 APK）");
        }
        Map<String, OtaCore.Entry> local = scan(localRoot);
        System.out.println("  本地基线 " + local.size() + " 个文件");

        OtaCore.Plan plan = OtaCore.plan(remote, local);
        System.out.println("\n差量：" + plan.need.size() + " 个文件，" + OtaCore.human(plan.bytes)
                + "（" + String.format("%.2f%%", plan.ratio * 100) + " 全量）");
        for (OtaCore.Entry e : plan.need) {
            System.out.println("    - " + e.path + "  " + OtaCore.human(e.size));
        }

        File otaRoot = new File("/tmp/ota-live/ota");
        OtaCore.deleteTree(new File("/tmp/ota-live"));
        otaRoot.mkdirs();

        long t1 = System.currentTimeMillis();
        long got = OtaCore.apply(remote, local, otaRoot, null, new OtaCore.Log() {
            @Override
            public void line(String msg) {
                System.out.println("    · " + msg);
            }
        });
        long ms = System.currentTimeMillis() - t1;
        System.out.println("\n下载完成：" + OtaCore.human(got) + "，耗时 " + ms + "ms（"
                + String.format("%.0f", got / 1024d / (ms / 1000d)) + " KB/s）");

        // 校验：current 指向新版本，且每个下载文件都在、大小与 SHA-1 都对
        String cur = OtaCore.currentVersion(otaRoot);
        System.out.println("current = " + cur);
        if (!remote.version.equals(cur)) throw new IllegalStateException("current 未切换");

        int bad = 0;
        for (OtaCore.Entry e : plan.need) {
            File f = new File(new File(otaRoot, cur), e.path);
            if (!f.isFile() || f.length() != e.size) {
                System.out.println("  ✗ 缺失/大小不符：" + e.path);
                bad++;
                continue;
            }
            if (!OtaCore.sha1(f).equalsIgnoreCase(e.sha1)) {
                System.out.println("  ✗ SHA-1 不符：" + e.path);
                bad++;
            }
        }
        System.out.println(bad == 0 ? "  ✓ 全部文件校验通过" : "  ✗ " + bad + " 个文件异常");

        // 模拟「加载优先级」：ota 覆盖 + 内置回退
        String probe = "index.js";
        File hit = new File(new File(otaRoot, cur), probe);
        System.out.println("  " + probe + " 来自 OTA：" + (hit.isFile() ? "是（" + hit.length() + " 字节）" : "否"));
        String keep = "models/p8.min.gltf";
        File miss = new File(new File(otaRoot, cur), keep);
        System.out.println("  " + keep + " 未变更，回退内置：" + (!miss.isFile() ? "是" : "否（异常）"));

        if (bad > 0) System.exit(1);
        System.out.println("\n✓ 线上链路验证通过");
        System.exit(0);
    }

    private static Map<String, OtaCore.Entry> scan(File root) throws Exception {
        LinkedHashMap<String, OtaCore.Entry> out = new LinkedHashMap<String, OtaCore.Entry>();
        walk(root, root, out);
        return out;
    }

    private static void walk(File root, File dir, Map<String, OtaCore.Entry> out) throws Exception {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File k : kids) {
            if (k.isDirectory()) {
                walk(root, k, out);
            } else {
                String rel = k.getAbsolutePath().substring(root.getAbsolutePath().length() + 1)
                        .replace(File.separatorChar, '/');
                if (rel.equals("ota-base.json") || rel.equals("update.json")) continue;
                out.put(rel, new OtaCore.Entry(rel, k.length(), OtaCore.sha1(k)));
            }
        }
    }
}
