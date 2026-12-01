import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import com.tailuge.billiards.cn.OtaCore;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * 热更新链路端到端验证（开发工具，不进 APK）。
 *
 * 在一个进程里起真实的 HTTP 服务器（带分享码鉴权，模拟线上网关），
 * 然后用 OtaCore 走完整流程：全量 → 增量 → 坏包 → 404 → 回滚。
 * 这样能在不依赖手机的情况下证明「下载 / 校验 / 切换 / 失败不落地」全都成立。
 *
 * 运行：
 *   javac -d /tmp/ota-test-classes tools/OtaTest.java src/com/tailuge/billiards/cn/OtaCore.java
 *   java -cp /tmp/ota-test-classes OtaTest
 */
public class OtaTest {

    private static int pass = 0;
    private static int fail = 0;
    private static final String SC = "SC-TEST-42";

    public static void main(String[] args) throws Exception {
        File root = new File("/tmp/ota-e2e");
        OtaCore.deleteTree(root);
        final File srv = new File(root, "server");
        File ota = new File(root, "ota");
        srv.mkdirs();
        ota.mkdirs();

        // ---------------- 版本 v1：三个文件
        write(srv, "index.js", "console.log('v1')\n".getBytes("UTF-8"));
        write(srv, "css/a.css", ".a{color:red}\n".getBytes("UTF-8"));
        write(srv, "models/m.bin", randomBytes(220 * 1024));

        final HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String query = ex.getRequestURI().getQuery();
                if (query == null || !query.contains("sharecode=" + SC)) {
                    ex.sendResponseHeaders(403, -1);
                    ex.close();
                    return;
                }
                String path = ex.getRequestURI().getPath();
                if (path.equals("/update.json")) {
                    byte[] body = currentManifest.getBytes("UTF-8");
                    ex.sendResponseHeaders(200, body.length);
                    ex.getResponseBody().write(body);
                    ex.close();
                    return;
                }
                if (!path.startsWith("/files/")) {
                    ex.sendResponseHeaders(404, -1);
                    ex.close();
                    return;
                }
                File f = new File(srv, path.substring("/files/".length()));
                if (!f.isFile()) {
                    ex.sendResponseHeaders(404, -1);
                    ex.close();
                    return;
                }
                long len = f.length();
                ex.sendResponseHeaders(200, len);
                OutputStream out = ex.getResponseBody();
                FileInputStream in = new FileInputStream(f);
                copy(in, out);
                in.close();
                out.close();
                ex.close();
            }
        });
        server.start();
        int port = server.getAddress().getPort();
        String base = "http://127.0.0.1:" + port + "/files/";
        System.out.println("本地更新服务器：" + base + "（分享码 " + SC + "）\n");

        // ---------------- 1. 版本比较
        section("版本比较");
        ok("1.15.0 > 1.14.3", OtaCore.compareVersion("1.15.0", "1.14.3") > 0);
        ok("1.15.0 == 1.15.0-26112016", OtaCore.compareVersion("1.15.0", "1.15.0-26112016") == 0);
        ok("1.15.10 > 1.15.9", OtaCore.compareVersion("1.15.10", "1.15.9") > 0);
        ok("1.9 < 1.10", OtaCore.compareVersion("1.9", "1.10") < 0);
        ok("2.0.0 > 1.99.99", OtaCore.compareVersion("2.0.0", "1.99.99") > 0);

        // ---------------- 2. JSON 解析
        section("清单解析");
        String sample = "{\"version\":\"1.2.3\",\"files\":{\"a b.js\":{\"s\":12,\"h\":\"AA\"}},"
                + "\"deleted\":[\"x.css\"],\"nested\":{\"k\":[1,2,3]},\"esc\":\"a\\\"b\\n\"}";
        OtaCore.Manifest sm = OtaCore.parseManifest(sample);
        ok("version 解析", "1.2.3".equals(sm.version));
        ok("带空格文件名", sm.files.containsKey("a b.js"));
        ok("大小写归一", "aa".equals(sm.files.get("a b.js").sha1));
        ok("deleted 解析", sm.deleted.size() == 1 && "x.css".equals(sm.deleted.get(0)));

        // ---------------- 3. 首次全量（新装，无 OTA 目录）
        section("首次全量下载");
        String m1 = manifestOf("1.15.0", srv, base, new ArrayList<String>());
        currentManifest = m1;
        OtaCore.Manifest v1 = OtaCore.parseManifest(m1);
        long t0 = System.currentTimeMillis();
        long bytes1 = OtaCore.apply(v1, new LinkedHashMap<String, OtaCore.Entry>(), ota, null, log());
        ok("下载字节 = 全量", bytes1 == v1.totalBytes, bytes1 + " / " + v1.totalBytes);
        ok("current = 1.15.0", "1.15.0".equals(OtaCore.currentVersion(ota)));
        ok("index.js 落地", new File(ota, "1.15.0/index.js").isFile());
        ok("子目录保留", new File(ota, "1.15.0/models/m.bin").isFile());
        ok("_manifest.json 可读回", OtaCore.readManifest(ota, "1.15.0") != null);
        System.out.println("  耗时 " + (System.currentTimeMillis() - t0) + "ms\n");

        // ---------------- 4. 增量：改 1 个、增 1 个、删 1 个
        section("增量下载（v1.15.0 → v1.15.1）");
        write(srv, "index.js", "console.log('v2')\n".getBytes("UTF-8"));
        new File(srv, "css/a.css").delete();
        write(srv, "assets/new.png", randomBytes(9000));
        List<String> del = new ArrayList<String>();
        del.add("css/a.css");
        String m2 = manifestOf("1.15.1", srv, base, del);
        currentManifest = m2;
        OtaCore.Manifest v2 = OtaCore.parseManifest(m2);

        Map<String, OtaCore.Entry> local = OtaCore.toMap(OtaCore.readManifest(ota, "1.15.0"));
        OtaCore.Plan plan = OtaCore.plan(v2, local);
        ok("只需下 2 个文件", plan.need.size() == 2, describe(plan.need));
        ok("增量 < 全量 10%", plan.bytes < v2.totalBytes * 0.1,
                OtaCore.human(plan.bytes) + " / " + OtaCore.human(v2.totalBytes));

        long bytes2 = OtaCore.apply(v2, local, ota, null, log());
        ok("下载字节 = 增量", bytes2 == plan.bytes, bytes2 + " / " + plan.bytes);
        ok("current = 1.15.1", "1.15.1".equals(OtaCore.currentVersion(ota)));
        ok("新文件落地", new File(ota, "1.15.1/assets/new.png").isFile());
        ok("旧版本目录仍留（供回滚）", new File(ota, "1.15.0").isDirectory());

        OtaCore.Manifest now = OtaCore.readManifest(ota, "1.15.1");
        ok("清单记下了删除项", now.deleted.contains("css/a.css"));

        // 再检查一次：应该没有可下的
        OtaCore.Plan again = OtaCore.plan(v2, OtaCore.toMap(now));
        ok("二次检查无差异", again.isEmpty(), again.need.size() + " 个待下载");
        long bytes3 = OtaCore.apply(v2, OtaCore.toMap(now), ota, null, log());
        ok("无差异时下载 0 字节", bytes3 == 0);

        // ---------------- 5. 坏包：SHA-1 不匹配必须失败且不切换
        section("坏包保护");
        write(srv, "index.js", "console.log('v3')\n".getBytes("UTF-8"));
        String m3 = manifestOf("1.15.2", srv, base, new ArrayList<String>());
        // 故意把 index.js 的 sha1 改成错的
        String broken = m3.replace(sha1Of(new File(srv, "index.js")), repeat("0", 40));
        currentManifest = broken;
        boolean threw = false;
        try {
            OtaCore.apply(OtaCore.parseManifest(broken), OtaCore.toMap(now), ota, null, log());
        } catch (IOException e) {
            threw = true;
            System.out.println("  预期失败：" + e.getMessage());
        }
        ok("坏包抛异常", threw);
        ok("坏包后 current 未变", "1.15.1".equals(OtaCore.currentVersion(ota)));
        ok("暂存目录已清理", !new File(ota, ".tmp-1.15.2").exists()
                && !new File(ota, "1.15.2").exists());

        // ---------------- 6. 404：清单指向不存在的文件
        section("缺文件保护");
        String m4 = manifestOf("1.15.3", srv, base, new ArrayList<String>());
        write(srv, "gone.js", "x".getBytes("UTF-8"));
        m4 = manifestOf("1.15.3", srv, base, new ArrayList<String>());
        new File(srv, "gone.js").delete();     // 清单里有、磁盘上没有
        currentManifest = m4;
        boolean threw404 = false;
        try {
            OtaCore.apply(OtaCore.parseManifest(m4), OtaCore.toMap(now), ota, null, log());
        } catch (IOException e) {
            threw404 = true;
            System.out.println("  预期失败：" + e.getMessage());
        }
        ok("缺失文件抛异常", threw404);
        ok("失败后 current 仍是 1.15.1", "1.15.1".equals(OtaCore.currentVersion(ota)));

        // ---------------- 7. 断网
        section("断网保护");
        server.stop(0);
        boolean netFail = false;
        try {
            OtaCore.httpGetString(base + "index.js?sharecode=" + SC, 2000, 3000);
        } catch (IOException e) {
            netFail = true;
        }
        ok("服务器关闭后请求失败", netFail);
        ok("断网不影响已生效版本", "1.15.1".equals(OtaCore.currentVersion(ota)));

        // ---------------- 8. 清理与回滚
        section("清理与回滚");
        OtaCore.prune(ota, "1.15.1", null);
        ok("旧版本目录被清理", !new File(ota, "1.15.0").exists());
        ok("当前版本仍在", new File(ota, "1.15.1/index.js").isFile());

        OtaCore.rollback(ota);
        ok("回滚后 current 为空", OtaCore.currentVersion(ota).length() == 0);
        ok("回滚后目录清空", ota.listFiles() == null || ota.listFiles().length == 0);

        // ---------------- 9. 分享码缺失
        section("分享码校验");
        HttpServer s2 = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s2.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                if (ex.getRequestURI().getQuery() == null) {
                    ex.sendResponseHeaders(403, -1);
                } else {
                    byte[] b = "{\"version\":\"9.9.9\",\"files\":{}}".getBytes("UTF-8");
                    ex.sendResponseHeaders(200, b.length);
                    ex.getResponseBody().write(b);
                }
                ex.close();
            }
        });
        s2.start();
        String u2 = "http://127.0.0.1:" + s2.getAddress().getPort() + "/update.json";
        boolean noCode = false;
        try {
            OtaCore.httpGetString(u2, 2000, 3000);
        } catch (IOException e) {
            noCode = true;
        }
        ok("不带分享码被拒（403）", noCode);
        String withCode = OtaCore.httpGetString(OtaCore.withQuery(u2, SC, "1"), 2000, 3000);
        ok("带分享码可读", withCode.contains("9.9.9"));
        s2.stop(0);

        // ---------------- 10. 自愈：inspect 检测「清单推进但文件没落全」坏状态
        section("自愈：本地完整性自检");
        File healRoot = new File(root, "heal");
        OtaCore.deleteTree(healRoot);
        healRoot.mkdirs();
        // 用独立的干净目录构造清单，避免被前面用例改写过的 srv 目录干扰
        File healSrc = new File(root, "heal-src");
        healSrc.mkdirs();
        write(healSrc, "index.js", "console.log('v-heal')\n".getBytes("UTF-8"));
        write(healSrc, "css/a.css", ".a{color:blue}\n".getBytes("UTF-8"));
        String hm = manifestOf("1.16.0", healSrc, base, new ArrayList<String>());
        OtaCore.Manifest hManifest = OtaCore.parseManifest(hm);
        File hVerDir = new File(healRoot, "1.16.0");
        hVerDir.mkdirs();
        // 只落下 index.js，css/a.css 缺失 → 模拟坏状态
        write(hVerDir, "index.js", "console.log('v-heal')\n".getBytes("UTF-8"));
        OtaCore.writeText(new File(hVerDir, "_manifest.json"), hm);

        OtaCore.LocalState ls = OtaCore.inspect(hManifest, hVerDir, null);
        ok("坏状态被检出", !ls.healthy() && ls.broken.contains("css/a.css"),
                "broken=" + ls.broken);
        ok("坏文件用占位强制重下", "".equals(ls.effective.get("css/a.css").sha1));
        ok("健康文件保持真实哈希", hManifest.files.get("index.js").sha1.equals(
                ls.effective.get("index.js").sha1));

        // 补齐后应判定为 healthy
        write(hVerDir, "css/a.css", ".a{color:blue}\n".getBytes("UTF-8"));
        OtaCore.LocalState ls2 = OtaCore.inspect(hManifest, hVerDir, null);
        ok("补齐后判定为健康", ls2.healthy());
        // 用补齐前的真实状态做 plan：缺失文件必须被检出为待下载
        OtaCore.LocalState lsBad = OtaCore.inspect(hManifest,
                new File(healRoot, "1.16.0-bad"), null);
        write(new File(healRoot, "1.16.0-bad"), "index.js",
                "console.log('v-heal')\n".getBytes("UTF-8"));
        lsBad = OtaCore.inspect(hManifest, new File(healRoot, "1.16.0-bad"), null);
        OtaCore.Plan healPlan = OtaCore.plan(hManifest, lsBad.effective);
        ok("坏状态能被 plan 检出待下载", !healPlan.isEmpty()
                && healPlan.need.size() == 1, describe(healPlan.need));

        // ---------------- 11. 自愈：继承修复（新版本目录保留历史覆盖文件）
        section("自愈：apply 继承历史覆盖集");
        // 前面的断网测试把主 server 关了，这里重启一个只服务于 srv 目录的临时 server。
        final HttpServer healServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        healServer.setExecutor(Executors.newFixedThreadPool(2));
        healServer.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange ex) throws IOException {
                String q = ex.getRequestURI().getQuery();
                if (q == null || !q.contains("sharecode=" + SC)) {
                    ex.sendResponseHeaders(403, -1);
                    ex.close();
                    return;
                }
                String path = ex.getRequestURI().getPath();
                File f = new File(srv, path.startsWith("/files/")
                        ? path.substring("/files/".length()) : path);
                if (!f.isFile()) {
                    ex.sendResponseHeaders(404, -1);
                    ex.close();
                    return;
                }
                long len = f.length();
                ex.sendResponseHeaders(200, len);
                OutputStream out = ex.getResponseBody();
                FileInputStream in = new FileInputStream(f);
                copy(in, out);
                in.close();
                out.close();
                ex.close();
            }
        });
        healServer.start();
        String healBase = "http://127.0.0.1:" + healServer.getAddress().getPort() + "/files/";

        File inhRoot = new File(root, "inherit");
        OtaCore.deleteTree(inhRoot);
        inhRoot.mkdirs();
        // 当前版本目录只含 index.js + models/m.bin；后者是更早覆盖的、本版未变
        File inhCur = new File(inhRoot, "1.16.0");
        inhCur.mkdirs();
        write(inhCur, "index.js", "console.log('old')\n".getBytes("UTF-8"));
        write(inhCur, "models/m.bin", randomBytes(4096));
        OtaCore.writeText(new File(inhRoot, "current"), "1.16.0");
        // 用干净的源目录构造清单：index.js（本版变化）+ models/m.bin（本版未变）
        File inhSrc = new File(root, "inherit-src");
        inhSrc.mkdirs();
        // 同步到 srv，使 healServer 提供的内容与清单声明逐字节一致
        write(inhSrc, "index.js", "console.log('new')\n".getBytes("UTF-8"));
        byte[] modelBytes = randomBytes(2048);
        write(inhSrc, "models/m.bin", modelBytes);
        write(srv, "index.js", "console.log('new')\n".getBytes("UTF-8"));
        write(srv, "models/m.bin", modelBytes);
        String im = manifestOf("1.16.1", inhSrc, healBase, new ArrayList<String>());
        OtaCore.Manifest iManifest = OtaCore.parseManifest(im);
        // local 里让 index.js 哈希错误 → plan 需下载 index.js（触发 apply 主体），
        // models/m.bin 给出正确哈希（本版无需下载，须靠继承保留）。
        Map<String, OtaCore.Entry> iLocal = OtaCore.toMap(iManifest);
        iLocal.put("index.js", new OtaCore.Entry("index.js", 0, "deadbeef"));
        OtaCore.apply(iManifest, iLocal, inhRoot, null, log());
        ok("新版本目录继承了未变更的模型文件",
                new File(inhRoot, "1.16.1/models/m.bin").isFile());
        ok("新版本目录写下了完整清单",
                OtaCore.readManifest(inhRoot, "1.16.1") != null);
        ok("新版本目录更新了变化的 index.js",
                OtaCore.sha1(new File(inhRoot, "1.16.1/index.js"))
                        .equalsIgnoreCase(iManifest.files.get("index.js").sha1));
        healServer.stop(0);

        System.out.println("\n========================================");
        System.out.println("通过 " + pass + " 项，失败 " + fail + " 项");
        System.out.println("========================================");
        // HttpServer 的线程池是非守护线程，不显式退出会一直挂着
        System.exit(fail > 0 ? 1 : 0);
    }

    // ---------------------------------------------------------------- 工具

    private static String currentManifest = "";

    private static void section(String name) {
        System.out.println("[ " + name + " ]");
    }

    private static void ok(String name, boolean cond) {
        ok(name, cond, "");
    }

    private static void ok(String name, boolean cond, String detail) {
        if (cond) {
            pass++;
            System.out.println("  ✓ " + name + (detail.length() > 0 ? "  (" + detail + ")" : ""));
        } else {
            fail++;
            System.out.println("  ✗ " + name + (detail.length() > 0 ? "  (" + detail + ")" : ""));
        }
    }

    private static String describe(List<OtaCore.Entry> list) {
        StringBuilder sb = new StringBuilder();
        for (OtaCore.Entry e : list) {
            if (sb.length() > 0) sb.append(", ");
            sb.append(e.path);
        }
        return sb.toString();
    }

    private static String repeat(String s, int n) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) sb.append(s);
        return sb.toString();
    }

    private static OtaCore.Log log() {
        return new OtaCore.Log() {
            @Override
            public void line(String msg) {
                System.out.println("    · " + msg);
            }
        };
    }

    private static void write(File dir, String rel, byte[] data) throws IOException {
        File f = new File(dir, rel);
        File p = f.getParentFile();
        if (p != null && !p.exists()) p.mkdirs();
        FileOutputStream out = new FileOutputStream(f);
        out.write(data);
        out.close();
    }

    private static byte[] randomBytes(int n) {
        byte[] b = new byte[n];
        java.util.Random r = new java.util.Random(12345);
        r.nextBytes(b);
        return b;
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[32 * 1024];
        int r;
        while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
    }

    private static String sha1Of(File f) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            FileInputStream in = new FileInputStream(f);
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) md.update(buf, 0, r);
            in.close();
            byte[] d = md.digest();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < d.length; i++) {
                sb.append(String.format("%02x", d[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IOException(e);
        }
    }

    /** 扫描目录生成清单 JSON（与 tools/publish/make-ota.js 等价的最小实现） */
    private static String manifestOf(String version, File dir, String base, List<String> deleted)
            throws IOException {
        List<File> files = new ArrayList<File>();
        walk(dir, files);
        StringBuilder sb = new StringBuilder();
        long total = 0;
        StringBuilder body = new StringBuilder();
        int n = 0;
        for (File f : files) {
            String rel = f.getAbsolutePath().substring(dir.getAbsolutePath().length() + 1)
                    .replace(File.separatorChar, '/');
            if (rel.startsWith(".")) continue;
            long size = f.length();
            total += size;
            if (n++ > 0) body.append(",\n");
            body.append("    \"").append(rel).append("\": {\"s\": ").append(size)
                    .append(", \"h\": \"").append(sha1Of(f)).append("\"}");
        }
        sb.append("{\n  \"version\": \"").append(version).append("\",\n");
        sb.append("  \"base\": \"").append(base).append("\",\n");
        sb.append("  \"sharecode\": \"").append(SC).append("\",\n");
        sb.append("  \"totalBytes\": ").append(total).append(",\n");
        sb.append("  \"deleted\": [");
        for (int i = 0; i < deleted.size(); i++) {
            if (i > 0) sb.append(", ");
            sb.append("\"").append(deleted.get(i)).append("\"");
        }
        sb.append("],\n  \"files\": {\n").append(body).append("\n  }\n}\n");
        return sb.toString();
    }

    private static void walk(File dir, List<File> out) {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File k : kids) {
            if (k.isDirectory()) walk(k, out);
            else if (k.isFile()) out.add(k);
        }
    }
}
