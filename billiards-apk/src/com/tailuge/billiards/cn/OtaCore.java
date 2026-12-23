package com.tailuge.billiards.cn;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 资源热更新内核（v1.15.0）。
 *
 * ★ 本类刻意**不引用任何 android.* 类型**：
 *   热更新最怕「逻辑看着对、真机跑起来错」，而 APK 只能在手机上验证一次。
 *   把全部算法（清单解析 / 版本比较 / 差量计算 / 下载校验 / 原子切换 / 回滚）
 *   写成纯 java.io + java.net，就能在开发机的 JVM 里对着真实 HTTP 服务器
 *   跑完整链路，真机上只剩「把 File 路径换成 getFilesDir()」这一层薄封装。
 *
 * 数据目录结构（app 私有目录，无需任何存储权限）：
 *
 *   <root>/ota/current                 当前生效版本号（纯文本，如 "1.15.1"）
 *   <root>/ota/1.15.1/_manifest.json   该版本的完整清单（= 服务端 update.json 原样）
 *   <root>/ota/1.15.1/index.js         仅存放「与内置 assets 不同」的文件
 *   <root>/ota/1.15.1/models/xxx.bin   （目录层级与 dist 一致）
 *   <root>/ota/.tmp-1.15.1/            下载中的暂存目录，成功后整体 rename
 *
 * 加载优先级：ota/<current>/<path> → assets/dist/<path>。
 * 也就是说热更新只做「覆盖」，不必复制 44MB 的模型资源，磁盘占用等于增量大小。
 *
 * 失败安全：
 *   · 任何一步异常 → 删掉 .tmp-<ver>，current 不变，继续用旧版本；
 *   · current 的写入是在全部文件校验通过、目录 rename 完成之后才做的，
 *     中途断电最坏结果是「多一个无用目录」，绝不会出现半新半旧的混合状态。
 */
public final class OtaCore {

    /** 清单里 apk 字段约定的 User-Agent（便于服务端区分 WebView 与更新器流量） */
    public static final String UA = "BilliardsCN-OTA/1";

    /** 内置基线清单文件名（构建时生成，随 assets/dist 一起打进 APK） */
    public static final String BASE_MANIFEST = "ota-base.json";

    /** 生效版本指针文件名 */
    public static final String CURRENT = "current";

    // ---------------------------------------------------------------- 数据模型

    /** 单个文件条目 */
    public static final class Entry {
        public final String path;
        public final long size;
        public final String sha1;
        /** v2.4.6：SHA-256（新清单必带；旧本地缓存清单可为空，为空时回退 SHA-1 比对） */
        public final String sha256;

        public Entry(String path, long size, String sha1) {
            this(path, size, sha1, "");
        }

        public Entry(String path, long size, String sha1, String sha256) {
            this.path = path;
            this.size = size;
            this.sha1 = sha1 == null ? "" : sha1.toLowerCase();
            this.sha256 = sha256 == null ? "" : sha256.toLowerCase();
        }

        @Override
        public String toString() {
            return path + " (" + size + "B, " + sha1 + ")";
        }
    }

    /** 一份版本清单（服务端 update.json 与本地 _manifest.json 同构） */
    public static final class Manifest {
        public String version = "";
        public String build = "";
        public String base = "";
        public String sharecode = "";
        public String notes = "";
        /** v1.23.21：版本发布日期（YYYY-MM-DD），更新弹窗展示用，空则回退 generated 前 10 位 */
        public String releaseDate = "";
        /** v1.23.21：清单生成时间（ISO），作为发布日期兜底 */
        public String generated = "";
        public long totalBytes;
        public String minShell = "";      // 要求的最低壳版本（空 = 不限制）
        public String apkVersion = "";
        public String apkName = "";
        public String apkSha1 = "";
        /** v2.4.6：APK 的 SHA-256（清单签名有效时可信） */
        public String apkSha256 = "";
        public long apkSize;
        /** v2.4.6：清单 RSA-SHA256 签名（Base64），缺签名/验签失败一律拒绝 */
        public String sig = "";
        /** 服务端下发的原始 JSON，落盘成 _manifest.json 供下次做差 */
        public String rawJson = "";
        public final LinkedHashMap<String, Entry> files = new LinkedHashMap<String, Entry>();
        public final ArrayList<String> deleted = new ArrayList<String>();

        public boolean valid() {
            return version.length() > 0 && files.size() > 0;
        }
    }

    /** 差异计算结果 */
    public static final class Plan {
        public final ArrayList<Entry> need = new ArrayList<Entry>();
        public long bytes;
        /** 差异文件占比，用于判断「增量意义不大，直接全量」 */
        public double ratio;

        public boolean isEmpty() {
            return need.isEmpty();
        }
    }

    /**
     * 本地真实状态（v1.17.9 自愈核心）。
     *
     * 旧实现只看「当前版本清单记录」的哈希，于是设备一旦进入
     * 「清单指针推进了、实际文件没落全」的坏状态，plan() 永远判定无需下载，
     * 用户卡在旧界面且无法自愈。本结构按**磁盘真实文件**计算有效哈希：
     * 只有真实存在且 SHA-1 匹配的条目才算「已生效」，否则回退到 assets 基线哈希。
     *
     * effective : 参与差量计算的哈希表（每个文件在设备上真正生效版本的哈希）
     * broken    : 清单声称要、但磁盘上不存在或不匹配的 path（这些文件可用 baseline 兜底，也可重下）
     */
    public static final class LocalState {
        public final LinkedHashMap<String, Entry> effective = new LinkedHashMap<String, Entry>();
        public final ArrayList<String> broken = new ArrayList<String>();

        public boolean healthy() {
            return broken.isEmpty();
        }
    }

    public interface Progress {
        void onProgress(long done, long total);
    }

    public interface Log {
        void line(String msg);
    }

    // ---------------------------------------------------------------- 版本比较

    /**
     * 语义版本比较：返回 &lt;0 表示 a 旧于 b，0 相等，&gt;0 新于 b。
     * 段内非纯数字时退化按字符串比较（例如 "1.15.0-beta" 里的 beta），保证不会抛异常。
     */
    public static int compareVersion(String a, String b) {
        String[] x = splitVersion(a);
        String[] y = splitVersion(b);
        int n = Math.max(x.length, y.length);
        for (int i = 0; i < n; i++) {
            String p = i < x.length ? x[i] : "0";
            String q = i < y.length ? y[i] : "0";
            long pi = asLong(p);
            long qi = asLong(q);
            if (pi >= 0 && qi >= 0) {
                if (pi != qi) return pi < qi ? -1 : 1;
            } else {
                int c = p.compareTo(q);
                if (c != 0) return c < 0 ? -1 : 1;
            }
        }
        return 0;
    }

    private static String[] splitVersion(String v) {
        if (v == null) return new String[] { "0" };
        String s = v.trim();
        // 去掉构建戳后缀（1.15.0-26112016 只比前面三段）
        int cut = s.indexOf('-');
        if (cut > 0) s = s.substring(0, cut);
        return s.split("\\.");
    }

    private static long asLong(String s) {
        if (s.length() == 0 || s.length() > 9) return -1;
        long v = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return -1;
            v = v * 10 + (c - '0');
        }
        return v;
    }

    // ---------------------------------------------------------------- JSON

    /**
     * 极简 JSON 解析：只覆盖清单用得到的子集（对象 / 数组 / 字符串 / 数字 / bool / null）。
     * 不引第三方库（APK 目前零依赖，引入 gson 会让 dex 多 300KB）。
     */
    public static Object parseJson(String src) throws IOException {
        if (src == null) throw new IOException("empty json");
        P p = new P(src);
        p.skipWs();
        Object v = p.readValue();
        p.skipWs();
        if (p.i < p.n) throw new IOException("trailing garbage at " + p.i);
        return v;
    }

    private static final class P {
        private final String s;
        private final int n;
        private int i;

        P(String s) {
            this.s = s;
            this.n = s.length();
            this.i = 0;
        }

        void skipWs() {
            while (i < n) {
                char c = s.charAt(i);
                if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++;
                else break;
            }
        }

        Object readValue() throws IOException {
            skipWs();
            if (i >= n) throw new IOException("unexpected eof");
            char c = s.charAt(i);
            if (c == '{') return readObject();
            if (c == '[') return readArray();
            if (c == '"') return readString();
            if (c == 't') { expect("true"); return Boolean.TRUE; }
            if (c == 'f') { expect("false"); return Boolean.FALSE; }
            if (c == 'n') { expect("null"); return null; }
            return readNumber();
        }

        void expect(String lit) throws IOException {
            if (i + lit.length() > n || !s.startsWith(lit, i)) {
                throw new IOException("expect " + lit + " at " + i);
            }
            i += lit.length();
        }

        Map<String, Object> readObject() throws IOException {
            LinkedHashMap<String, Object> m = new LinkedHashMap<String, Object>();
            i++; // {
            skipWs();
            if (i < n && s.charAt(i) == '}') { i++; return m; }
            while (true) {
                skipWs();
                String k = readString();
                skipWs();
                if (i >= n || s.charAt(i) != ':') throw new IOException("expect : at " + i);
                i++;
                Object v = readValue();
                m.put(k, v);
                skipWs();
                if (i >= n) throw new IOException("unexpected eof in object");
                char c = s.charAt(i);
                if (c == ',') { i++; continue; }
                if (c == '}') { i++; return m; }
                throw new IOException("expect , or } at " + i);
            }
        }

        List<Object> readArray() throws IOException {
            ArrayList<Object> a = new ArrayList<Object>();
            i++; // [
            skipWs();
            if (i < n && s.charAt(i) == ']') { i++; return a; }
            while (true) {
                Object v = readValue();
                a.add(v);
                skipWs();
                if (i >= n) throw new IOException("unexpected eof in array");
                char c = s.charAt(i);
                if (c == ',') { i++; continue; }
                if (c == ']') { i++; return a; }
                throw new IOException("expect , or ] at " + i);
            }
        }

        String readString() throws IOException {
            if (i >= n || s.charAt(i) != '"') throw new IOException("expect string at " + i);
            i++;
            StringBuilder sb = new StringBuilder();
            while (i < n) {
                char c = s.charAt(i++);
                if (c == '"') return sb.toString();
                if (c != '\\') { sb.append(c); continue; }
                if (i >= n) break;
                char e = s.charAt(i++);
                switch (e) {
                    case '"': sb.append('"'); break;
                    case '\\': sb.append('\\'); break;
                    case '/': sb.append('/'); break;
                    case 'b': sb.append('\b'); break;
                    case 'f': sb.append('\f'); break;
                    case 'n': sb.append('\n'); break;
                    case 'r': sb.append('\r'); break;
                    case 't': sb.append('\t'); break;
                    case 'u':
                        if (i + 4 > n) throw new IOException("bad \\u escape");
                        sb.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                        i += 4;
                        break;
                    default: throw new IOException("bad escape \\" + e);
                }
            }
            throw new IOException("unterminated string");
        }

        Object readNumber() throws IOException {
            int start = i;
            boolean dot = false;
            while (i < n) {
                char c = s.charAt(i);
                if ((c >= '0' && c <= '9') || c == '-' || c == '+') { i++; continue; }
                if (c == '.' || c == 'e' || c == 'E') { dot = true; i++; continue; }
                break;
            }
            if (start == i) throw new IOException("bad number at " + start);
            String t = s.substring(start, i);
            try {
                if (dot) return Double.valueOf(t);
                return Long.valueOf(t);
            } catch (NumberFormatException ex) {
                throw new IOException("bad number: " + t);
            }
        }
    }

    // ---------------------------------------------------------------- 清单解析

    @SuppressWarnings("unchecked")
    public static Manifest parseManifest(String json) throws IOException {
        Object root = parseJson(json);
        if (!(root instanceof Map)) throw new IOException("manifest root is not object");
        Map<String, Object> m = (Map<String, Object>) root;
        Manifest out = new Manifest();
        out.rawJson = json;
        out.version = str(m.get("version"));
        out.build = str(m.get("build"));
        out.base = str(m.get("base"));
        out.sharecode = str(m.get("sharecode"));
        out.notes = str(m.get("notes"));
        out.releaseDate = str(m.get("releaseDate"));
        out.generated = str(m.get("generated"));
        out.minShell = str(m.get("minShell"));
        out.totalBytes = num(m.get("totalBytes"), 0);

        Object filesObj = m.get("files");
        if (filesObj instanceof Map) {
            Map<String, Object> fm = (Map<String, Object>) filesObj;
            for (Map.Entry<String, Object> e : fm.entrySet()) {
                Object v = e.getValue();
                if (!(v instanceof Map)) continue;
                Map<String, Object> d = (Map<String, Object>) v;
                String sha = str(d.get("h"));
                String sha256 = str(d.get("sha256"));
                long size = num(d.get("s"), -1);
                if (e.getKey().length() == 0 || sha.length() == 0) continue;
                out.files.put(e.getKey(), new Entry(e.getKey(), size, sha, sha256));
            }
        }

        Object delObj = m.get("deleted");
        if (delObj instanceof List) {
            List<Object> dl = (List<Object>) delObj;
            for (int i = 0; i < dl.size(); i++) {
                String s = str(dl.get(i));
                if (s.length() > 0) out.deleted.add(s);
            }
        }

        Object apkObj = m.get("apk");
        if (apkObj instanceof Map) {
            Map<String, Object> am = (Map<String, Object>) apkObj;
            out.apkVersion = str(am.get("version"));
            out.apkName = str(am.get("name"));
            out.apkSha1 = str(am.get("sha1"));
            out.apkSha256 = str(am.get("sha256"));
            out.apkSize = num(am.get("size"), 0);
        }
        out.sig = str(m.get("sig"));
        // v2.4.6：强制验签 —— 清单必须带 RSA-SHA256 签名且与规范串一致；
        // 缺签名或签名无效直接拒绝（防镜像/网络劫持篡改文件表、下载地址与 APK 信息）。
        if (out.sig.length() == 0) throw new IOException("manifest unsigned");
        if (!verifySignature(canonical(out), out.sig)) {
            throw new IOException("manifest signature invalid");
        }
        return out;
    }

    // ---------------------------------------------------------------- v2.4.6 清单签名

    /** 内置 OTA 清单验签公钥（X.509 SPKI DER 的 Base64；私钥只保存在构建机 ~/.config/taiqiu-release/） */
    private static final String OTA_PUBKEY_B64 =
            "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp0RQ44tQHzFZO6yojDK+PcGmw9lyjXmZshumpKeIHHkbqSO83RgxNTjzr8kiKzPN2YuG66cQI3bFbu8ZHzv6vr2AyqXz8SctEMtczVy2+vDD9NOhVy43gjm8He0tuFAk1mCM3bo7vdqqxT3vKRyV7a7zzQ7bHxIXuz0RaElkJgGRTBNMdk6Gz0tUALwzy01HcbB4Uop3OvtsRkrNDyN8csln9Km9IJRoO4suLARzRh6T+tlEy8jOcAkdQ0Dq9130FvI2QYbzAwMZiqddKCbZ11ILlUtOTZbQNiMhV4OpKdOG0OtoBfEeiU8R9gUFFlxZev2aWNG/J7kKnsJmQDzzcQIDAQAB";

    /**
     * 清单规范串（与 tools/publish/make-ota.js 的 manifestCanonical 逐字节一致）：
     * 固定字段顺序 + 换行分隔 + 文件按路径排序；任何受保护字段改动都会使签名失效。
     */
    public static String canonical(Manifest m) {
        StringBuilder sb = new StringBuilder(1024 + m.files.size() * 128);
        sb.append("ota-manifest-v1\n");
        sb.append("app=billiards-cn\n");
        sb.append("version=").append(nz(m.version)).append('\n');
        sb.append("build=").append(nz(m.build)).append('\n');
        sb.append("minShell=").append(nz(m.minShell)).append('\n');
        sb.append("base=").append(nz(m.base)).append('\n');
        sb.append("sharecode=").append(nz(m.sharecode)).append('\n');
        if (m.apkName.length() > 0) {
            sb.append("apk=").append(m.apkName).append('|').append(m.apkSize).append('|')
              .append(nz(m.apkSha1)).append('|').append(nz(m.apkSha256)).append('\n');
        } else {
            sb.append("apk=\n");
        }
        ArrayList<String> del = new ArrayList<String>(m.deleted);
        Collections.sort(del);
        sb.append("deleted=");
        for (int i = 0; i < del.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(del.get(i));
        }
        sb.append('\n');
        TreeMap<String, Entry> sorted = new TreeMap<String, Entry>(m.files);
        for (Map.Entry<String, Entry> me : sorted.entrySet()) {
            Entry e = me.getValue();
            sb.append("file=").append(me.getKey()).append('|').append(e.size).append('|')
              .append(nz(e.sha1)).append('|').append(nz(e.sha256)).append('\n');
        }
        return sb.toString();
    }

    private static boolean verifySignature(String data, String sigB64) {
        try {
            byte[] spki = b64decode(OTA_PUBKEY_B64);
            PublicKey pk = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(spki));
            Signature s = Signature.getInstance("SHA256withRSA");
            s.initVerify(pk);
            s.update(data.getBytes("UTF-8"));
            return s.verify(b64decode(sigB64));
        } catch (Throwable t) {
            return false;
        }
    }

    /** 极简 Base64 解码（保持本类零 android.* 依赖，可在 JVM 单测；不依赖 API 26 的 java.util.Base64） */
    private static byte[] b64decode(String in) {
        String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        int[] map = new int[128];
        for (int i = 0; i < map.length; i++) map[i] = -1;
        for (int i = 0; i < chars.length(); i++) map[chars.charAt(i)] = i;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int val = 0, bits = 0;
        for (int i = 0; i < in.length(); i++) {
            char c = in.charAt(i);
            if (c == '=' || c == '\n' || c == '\r' || c == ' ') continue;
            if (c >= 128 || map[c] < 0) throw new IllegalArgumentException("bad base64");
            val = (val << 6) | map[c];
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.write((val >> bits) & 0xFF);
            }
        }
        return out.toByteArray();
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static long num(Object o, long def) {
        if (o instanceof Long) return ((Long) o).longValue();
        if (o instanceof Double) return ((Double) o).longValue();
        if (o instanceof String) {
            long v = asLong((String) o);
            return v < 0 ? def : v;
        }
        return def;
    }

    // ---------------------------------------------------------------- 差量计算

    /**
     * 与服务端清单做差：本地缺的、大小或 SHA-1 不同的，全部要下。
     * 本地多出来的文件不删（无害，且能让「删了又加回」的文件免下载）。
     */
    public static Plan plan(Manifest remote, Map<String, Entry> local) {
        Plan p = new Plan();
        long totalRemote = 0;
        for (Map.Entry<String, Entry> e : remote.files.entrySet()) {
            Entry r = e.getValue();
            totalRemote += r.size;
            Entry l = local == null ? null : local.get(r.path);
            boolean same = l != null && l.size == r.size
                    && (r.sha256.length() > 0 && l.sha256.length() > 0
                        ? l.sha256.equalsIgnoreCase(r.sha256)
                        : l.sha1.equals(r.sha1));
            if (!same) {
                p.need.add(r);
                p.bytes += r.size;
            }
        }
        if (remote.totalBytes <= 0) remote.totalBytes = totalRemote;
        p.ratio = totalRemote <= 0 ? 1d : (double) p.bytes / (double) totalRemote;
        return p;
    }

    /** 把 Manifest 序列化成清单 JSON（rawJson 缺失时的兜底） */
    public static String serialize(Manifest m) {
        StringBuilder sb = new StringBuilder(1024 + m.files.size() * 96);
        sb.append("{\"version\":\"").append(esc(m.version)).append("\",");
        sb.append("\"build\":\"").append(esc(m.build)).append("\",");
        sb.append("\"base\":\"").append(esc(m.base)).append("\",");
        sb.append("\"sharecode\":\"").append(esc(m.sharecode)).append("\",");
        sb.append("\"totalBytes\":").append(m.totalBytes).append(",");
        sb.append("\"files\":{");
        boolean first = true;
        for (Entry e : m.files.values()) {
            if (!first) sb.append(",");
            first = false;
            sb.append("\"").append(esc(e.path)).append("\":{\"s\":").append(e.size)
              .append(",\"h\":\"").append(e.sha1).append("\"}");
        }
        sb.append("},\"deleted\":[");
        for (int i = 0; i < m.deleted.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append("\"").append(esc(m.deleted.get(i))).append("\"");
        }
        sb.append("]}");
        return sb.toString();
    }

    private static String esc(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c == '\t') sb.append("\\t");
            else if (c < 0x20) sb.append(' ');
            else sb.append(c);
        }
        return sb.toString();
    }

    /** 把 Manifest 的文件表转成 map，供下次启动做差 */
    public static LinkedHashMap<String, Entry> toMap(Manifest m) {
        return new LinkedHashMap<String, Entry>(m.files);
    }

    /**
     * 按「磁盘真实文件」计算本地生效状态（v1.17.9 自愈核心，纯函数、可在 JVM 单测）。
     *
     * 背景：OTA 目录只存放「与内置 assets 不同的覆盖文件」，加载优先级是
     *   ota/&lt;ver&gt;/&lt;path&gt; → assets/dist/&lt;path&gt;。
     * 旧实现 localHashes() 直接返回清单声明的哈希，于是设备一旦进入
     * 「清单指针推进了、覆盖文件没落全」的坏状态，plan() 永远算出「无需下载」，
     * 用户卡在旧界面且**永不自愈**——这正是 v1.17.3 / v1.17.7 反复出现的根因。
     *
     * 判定规则（对每个清单条目 e）：
     *   1. ota 目录里文件真实存在且 size/sha1 匹配 → 真正生效，记 e；
     *   2. ota 目录里文件存在但校验失败（写坏） → broken，放一个必然不匹配的占位强制重下；
     *   3. ota 目录里缺失：
     *      a. 该文件相对基线有变化（本应被覆盖）→ broken，放占位强制重下；
     *      b. assets 基线本就是这个版本（无需覆盖）→ 正常，记 e。
     *
     * @param declared  当前生效版本的完整清单（来自 ota/&lt;ver&gt;/_manifest.json）
     * @param versionDir ota/&lt;ver&gt; 目录
     * @param baseline   内置基线清单（assets/dist/ota-base.json），可为 null
     */
    public static LocalState inspect(Manifest declared, File versionDir, Manifest baseline) {
        LocalState st = new LocalState();
        if (declared == null || !declared.valid()) return st;
        LinkedHashMap<String, Entry> baseFiles =
                baseline == null ? new LinkedHashMap<String, Entry>() : baseline.files;

        for (Entry e : declared.files.values()) {
            File f = new File(versionDir, e.path);
            Entry b = baseFiles.get(e.path);
            boolean differsFromBase = b == null
                    || b.size != e.size
                    || (e.sha256.length() > 0 && b.sha256.length() > 0
                        ? !b.sha256.equalsIgnoreCase(e.sha256)
                        : !b.sha1.equalsIgnoreCase(e.sha1));

            boolean otaOk = false;
            boolean otaExists = f.isFile();
            if (otaExists && f.length() == e.size) {
                try {
                    otaOk = e.sha256.length() > 0
                            ? sha256(f).equalsIgnoreCase(e.sha256)
                            : sha1(f).equalsIgnoreCase(e.sha1);
                } catch (Throwable ignored) {
                    otaOk = false;
                }
            }

            if (otaOk) {
                st.effective.put(e.path, e);                 // ① 覆盖文件真实生效
            } else if (otaExists || differsFromBase) {
                // ② 写坏 或 ③a 本应覆盖却缺失 → 强制重下
                st.broken.add(e.path);
                st.effective.put(e.path, new Entry(e.path, -1, ""));
            } else {
                // ③b assets 基线本就是该版本，无需覆盖
                st.effective.put(e.path, e);
            }
        }
        return st;
    }

    // ---------------------------------------------------------------- 网络

    /** 给一个完整地址追加查询参数（分享码 + 防缓存戳） */
    public static String withQuery(String url, String sharecode, String tag) {
        StringBuilder sb = new StringBuilder(url);
        char sep = url.indexOf('?') >= 0 ? '&' : '?';
        if (sharecode != null && sharecode.length() > 0) {
            sb.append(sep).append("sharecode=").append(enc(sharecode));
            sep = '&';
        }
        if (tag != null && tag.length() > 0) {
            sb.append(sep).append("t=").append(enc(tag));
        }
        return sb.toString();
    }

    /** 拼下载地址：base 补斜杠、路径逐段编码、附带分享码与防缓存戳 */
    public static String url(String base, String path, String sharecode, String tag) {
        String b = base == null ? "" : base.trim();
        if (b.length() == 0) b = "/";
        if (!b.endsWith("/")) b = b + "/";
        return withQuery(b + encodePath(path), sharecode, tag);
    }

    private static String encodePath(String path) {
        String[] segs = path.split("/");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < segs.length; i++) {
            if (i > 0) sb.append('/');
            sb.append(enc(segs[i]));
        }
        return sb.toString();
    }

    private static String enc(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8").replace("+", "%20");
        } catch (Exception e) {
            return s;
        }
    }

    public static String httpGetString(String url, int connectMs, int readMs) throws IOException {
        HttpURLConnection c = open(url, connectMs, readMs);
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code + " " + url);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            copy(in, bo, null);
            in.close();
            return new String(bo.toByteArray(), "UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private static HttpURLConnection open(String url, int connectMs, int readMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(connectMs);
        c.setReadTimeout(readMs);
        c.setInstanceFollowRedirects(true);
        // v2.1.6：禁止任何一层缓存复用旧的 update.json / 旧文件，
        // 否则发布切换期间容易拿到「旧清单 + 新文件」→ 大小/哈希不匹配。
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Accept", "*/*");
        c.setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate");
        c.setRequestProperty("Pragma", "no-cache");
        return c;
    }

    /** 下载单文件到 dst：先写 .part，边写边算 SHA-1，全部核对通过才 rename 成正式文件 */
    public static void downloadFile(String url, File dst, long expectSize, String expectSha1,
                                    Progress prog, long doneBase, long doneTotal,
                                    int connectMs, int readMs) throws IOException {
        downloadFile(url, dst, expectSize, expectSha1, "", prog, doneBase, doneTotal, connectMs, readMs);
    }

    /** v2.4.6：同时校验 SHA-1（兼容旧清单）与 SHA-256（新清单必带） */
    public static void downloadFile(String url, File dst, long expectSize, String expectSha1,
                                    String expectSha256, Progress prog, long doneBase, long doneTotal,
                                    int connectMs, int readMs) throws IOException {
        File dir = dst.getParentFile();
        if (dir != null && !dir.exists() && !dir.mkdirs()) {
            throw new IOException("mkdirs failed: " + dir);
        }
        File part = new File(dst.getAbsolutePath() + ".part");
        HttpURLConnection c = open(url, connectMs, readMs);
        InputStream in = null;
        FileOutputStream out = null;
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code + " " + url);
            long len = c.getContentLength();
            if (expectSize > 0 && len > 0 && len != expectSize) {
                throw new IOException("size header mismatch: " + len + " != " + expectSize);
            }
            MessageDigest md = md5OrSha1();
            MessageDigest md256;
            try {
                md256 = MessageDigest.getInstance("SHA-256");
            } catch (Exception ex) {
                throw new IOException("SHA-256 unavailable");
            }
            in = c.getInputStream();
            out = new FileOutputStream(part);
            byte[] buf = new byte[64 * 1024];
            long got = 0;
            int r;
            while ((r = in.read(buf)) > 0) {
                out.write(buf, 0, r);
                md.update(buf, 0, r);
                md256.update(buf, 0, r);
                got += r;
                if (prog != null && doneTotal > 0) {
                    prog.onProgress(doneBase + got, doneTotal);
                }
            }
            out.flush();
            out.close();
            out = null;
            if (expectSize > 0 && got != expectSize) {
                throw new IOException("size mismatch: " + got + " != " + expectSize);
            }
            String sha = hex(md.digest());
            if (expectSha1 != null && expectSha1.length() > 0 && !sha.equalsIgnoreCase(expectSha1)) {
                throw new IOException("sha1 mismatch: " + sha + " != " + expectSha1);
            }
            String sha256Got = hex(md256.digest());
            if (expectSha256 != null && expectSha256.length() > 0 && !sha256Got.equalsIgnoreCase(expectSha256)) {
                throw new IOException("sha256 mismatch: " + sha256Got + " != " + expectSha256);
            }
            if (dst.exists() && !dst.delete()) {
                throw new IOException("cannot replace " + dst);
            }
            if (!part.renameTo(dst)) throw new IOException("rename failed: " + part);
        } catch (IOException e) {
            if (out != null) {
                try { out.close(); } catch (Throwable ignored) {}
            }
            try { part.delete(); } catch (Throwable ignored) {}
            throw e;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Throwable ignored) {}
            }
            c.disconnect();
        }
    }

    private static MessageDigest md5OrSha1() throws IOException {
        try {
            return MessageDigest.getInstance("SHA-1");
        } catch (Exception e) {
            throw new IOException("SHA-1 unavailable");
        }
    }

    /** 流式 SHA-1（用于本地文件校验） */
    public static String sha1(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            MessageDigest md = md5OrSha1();
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) md.update(buf, 0, r);
            return hex(md.digest());
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
        }
    }

    /** v2.4.6：流式 SHA-256（本地文件校验） */
    public static String sha256(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) md.update(buf, 0, r);
            return hex(md.digest());
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("SHA-256 unavailable");
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
        }
    }

    private static String hex(byte[] b) {
        char[] d = "0123456789abcdef".toCharArray();
        char[] out = new char[b.length * 2];
        for (int i = 0; i < b.length; i++) {
            out[i * 2] = d[(b[i] >> 4) & 0xF];
            out[i * 2 + 1] = d[b[i] & 0xF];
        }
        return new String(out);
    }

    private static void copy(InputStream in, OutputStream out, Progress p) throws IOException {
        byte[] buf = new byte[32 * 1024];
        int r;
        long done = 0;
        while ((r = in.read(buf)) > 0) {
            out.write(buf, 0, r);
            done += r;
            if (p != null) p.onProgress(done, -1);
        }
    }

    // ---------------------------------------------------------------- 应用更新

    /**
     * 把服务端版本落到本地：下载缺失文件 → 校验 → 目录 rename → 写 current。
     *
     * @param remote   服务端清单
     * @param local    当前生效状态的全量哈希表（来自 _manifest.json 或内置 ota-base.json）
     * @param otaRoot  <filesDir>/ota
     * @return 本次实际下载的字节数；0 表示已是同一版本
     */
    public static long apply(Manifest remote, Map<String, Entry> local, File otaRoot,
                             Progress prog, Log log) throws IOException {
        if (remote == null || !remote.valid()) throw new IOException("invalid manifest");

        Plan plan = plan(remote, local);
        if (log != null) {
            log.line("版本 " + remote.version + "：共 " + remote.files.size()
                    + " 个文件，需要下载 " + plan.need.size() + " 个，" + human(plan.bytes));
        }
        if (plan.isEmpty()) {
            // v2.1.6：内容一致但版本号/清单变了（例如只改文案）时，也要落盘新清单并推进
            // current 指针；旧实现直接 return 0，指针永远停在旧版本，每次检查都重复提示。
            advancePointer(remote, otaRoot, log);
            return 0;
        }

        if (!otaRoot.exists() && !otaRoot.mkdirs()) {
            throw new IOException("cannot create " + otaRoot);
        }

        File tmp = new File(otaRoot, ".tmp-" + remote.version);
        if (tmp.exists()) deleteTree(tmp);
        if (!tmp.mkdirs()) throw new IOException("cannot create " + tmp);

        String base = remote.base == null || remote.base.length() == 0 ? "" : remote.base;
        long done = 0;
        try {
            // 继承当前生效版本的全部覆盖文件（v1.17.9 结构修复）。
            // 旧实现把新版本目录重建为「只含相对上一版增量」的目录，导致更早版本
            // 覆盖过、本版未再变化的文件丢失，open() 回退到旧的 assets 基线 →
            // 「显示已更新、界面却是旧的」。先把现有覆盖集整体复制进 tmp，
            // 再叠加本次 need，即可保证新版本目录是完整的覆盖集。
            String cur = currentVersion(otaRoot);
            if (cur.length() > 0) {
                File curDir = new File(otaRoot, cur);
                if (curDir.isDirectory()) copyTree(curDir, tmp);
            }

            for (int i = 0; i < plan.need.size(); i++) {
                Entry e = plan.need.get(i);
                String u = url(base, e.path, remote.sharecode, remote.version + "-" + i);
                File dst = new File(tmp, e.path);
                if (log != null) log.line("  下载 " + e.path + " (" + human(e.size) + ")");
                downloadFile(u, dst, e.size, e.sha1, e.sha256, prog, done, plan.bytes, 10000, 30000);
                done += e.size;
            }

            // 二次校验：确保暂存目录里的每个文件都对得上（防磁盘写坏 / 截断）
            for (int i = 0; i < plan.need.size(); i++) {
                Entry e = plan.need.get(i);
                File f = new File(tmp, e.path);
                if (!f.isFile() || f.length() != e.size) {
                    throw new IOException("missing/short after download: " + e.path);
                }
                String sha = e.sha256.length() > 0 ? sha256(f) : sha1(f);
                String want = e.sha256.length() > 0 ? e.sha256 : e.sha1;
                if (!sha.equalsIgnoreCase(want)) {
                    throw new IOException("hash mismatch after download: " + e.path);
                }
            }

            // 对新版本显式删除的文件：从继承来的 tmp 副本中移除，
            // 保证 open() 会因文件缺失而命中 deleted 规则、屏蔽 assets 旧文件。
            for (int i = 0; i < remote.deleted.size(); i++) {
                File gone = new File(tmp, remote.deleted.get(i));
                if (gone.exists()) deleteTree(gone);
            }

            // 落盘一份「完整清单」用于下次做差。正常情况下直接存服务端原文
            // （保证字段无损）；万一调用方给的是本地构造的对象，则现场序列化，
            // 绝不允许写出空文件——空清单会让下次启动退化成整体全量下载。
            String raw = remote.rawJson;
            if (raw == null || raw.length() == 0) raw = serialize(remote);
            writeText(new File(tmp, "_manifest.json"), raw);

            File target = new File(otaRoot, remote.version);
            if (target.exists()) deleteTree(target);
            if (!tmp.renameTo(target)) {
                // 极端情况下 rename 失败（跨挂载点），退化为逐文件拷贝后删除
                copyTree(tmp, target);
                deleteTree(tmp);
            }
            writeText(new File(otaRoot, CURRENT), remote.version);
            if (log != null) log.line("已切换到 " + remote.version + "（本次下载 " + human(plan.bytes) + "）");
        } catch (IOException e) {
            deleteTree(tmp);
            throw e;
        }
        return plan.bytes;
    }

    /**
     * v2.1.6：内容与本地一致时，只继承当前覆盖集并写新版本清单 + current 指针。
     * 这样「仅版本号/文案变化」的版本也能正常推进，不会每次检查都重复提示更新。
     */
    private static void advancePointer(Manifest remote, File otaRoot, Log log) throws IOException {
        String cur = currentVersion(otaRoot);
        if (remote.version.equals(cur)) return;
        if (!otaRoot.exists() && !otaRoot.mkdirs()) {
            throw new IOException("cannot create " + otaRoot);
        }
        File tmp = new File(otaRoot, ".tmp-" + remote.version);
        if (tmp.exists()) deleteTree(tmp);
        if (!tmp.mkdirs()) throw new IOException("cannot create " + tmp);
        try {
            if (cur.length() > 0) {
                File curDir = new File(otaRoot, cur);
                if (curDir.isDirectory()) copyTree(curDir, tmp);
            }
            String raw = remote.rawJson;
            if (raw == null || raw.length() == 0) raw = serialize(remote);
            writeText(new File(tmp, "_manifest.json"), raw);
            File target = new File(otaRoot, remote.version);
            if (target.exists()) deleteTree(target);
            if (!tmp.renameTo(target)) {
                copyTree(tmp, target);
                deleteTree(tmp);
            }
            writeText(new File(otaRoot, CURRENT), remote.version);
            if (log != null) log.line("已标记为 " + remote.version + "（内容一致，仅更新指针）");
        } catch (IOException e) {
            deleteTree(tmp);
            throw e;
        }
    }

    // ---------------------------------------------------------------- 自愈重试

    /** 供 {@link #applyResilient} 拉取最新清单（每次重试都会重新拉一次，跟随服务端变化） */
    public interface ManifestSource {
        Manifest fetch() throws IOException;
    }

    /** 供 {@link #applyResilient} 重新计算本地生效状态（重试时本地可能已被前一次部分改变） */
    public interface LocalSource {
        Map<String, Entry> local();
    }

    public static final class ApplyResult {
        public final String version;
        public final long bytes;
        /** true = 内容与本地一致（无需下载），version 已写入 current 指针 */
        public final boolean uptodate;

        ApplyResult(String version, long bytes, boolean uptodate) {
            this.version = version;
            this.bytes = bytes;
            this.uptodate = uptodate;
        }
    }

    /**
     * 判断异常是否属于「清单与服务器文件暂时不一致 / 发布进行中」的可重试错误。
     * 典型：size header mismatch（旧清单 + 新文件）、sha1 mismatch、HTTP 5xx/404。
     */
    public static boolean isRetryable(Throwable e) {
        if (e == null) return false;
        String m = e.getMessage();
        if (m == null) return false;
        if (m.startsWith("size header mismatch")
                || m.startsWith("size mismatch")
                || m.startsWith("sha1 mismatch")
                || m.startsWith("missing/short after download")) {
            return true;
        }
        return m.startsWith("HTTP 404 ")
                || m.startsWith("HTTP 500 ")
                || m.startsWith("HTTP 502 ")
                || m.startsWith("HTTP 503 ")
                || m.startsWith("HTTP 504 ");
    }

    /**
     * v2.1.6 彻底修复「size header mismatch / 更新失败」：
     * 每次尝试都重新拉取最新清单并按当前本地真实状态重建差量计划；如果下载校验
     * 失败（典型为发布切换窗口内「旧清单 + 新文件」），等待片刻后重新跟随最新清单
     * 重试，而不是把错误直接抛给用户。发布脚本在几秒内就会刷新清单，重试即可自动恢复。
     *
     * @param maxAttempts 总尝试次数（建议 5；间隔 0.8s / 1.5s / 1.5s / 1.5s）
     */
    public static ApplyResult applyResilient(ManifestSource source, LocalSource localSource,
                                             File otaRoot, Progress prog, Log log,
                                             int maxAttempts) throws IOException {
        if (maxAttempts < 1) maxAttempts = 1;
        IOException last = null;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            if (attempt > 1) {
                try {
                    Thread.sleep(attempt == 2 ? 800L : 1500L);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
            Manifest m;
            try {
                m = source.fetch();
            } catch (IOException fe) {
                last = fe;
                if (log != null) {
                    log.line("获取最新清单失败（" + attempt + "/" + maxAttempts + "）：" + fe.getMessage());
                }
                continue;
            }
            if (m == null || !m.valid()) {
                last = new IOException("清单内容无效（缺 version 或 files）");
                if (log != null) {
                    log.line("清单无效（" + attempt + "/" + maxAttempts + "）");
                }
                continue;
            }
            Map<String, Entry> local = localSource.local();
            Plan p = plan(m, local);
            if (p.isEmpty()) {
                advancePointer(m, otaRoot, log);
                return new ApplyResult(m.version, 0, true);
            }
            try {
                long bytes = apply(m, local, otaRoot, prog, log);
                if (attempt > 1 && log != null) {
                    log.line("第 " + attempt + " 次尝试成功：已更新到 " + m.version);
                }
                return new ApplyResult(m.version, bytes, false);
            } catch (IOException e) {
                last = e;
                if (log != null) {
                    log.line("下载校验失败（" + attempt + "/" + maxAttempts + "）：" + e.getMessage());
                }
                if (!isRetryable(e)) throw e;
            }
        }
        throw last != null ? last : new IOException("更新失败：服务器文件与清单不同步");
    }

    /** 读取 current 指向的版本号；无更新返回 "" */
    public static String currentVersion(File otaRoot) {
        try {
            File f = new File(otaRoot, CURRENT);
            if (!f.isFile()) return "";
            String s = readText(f).trim();
            if (s.length() == 0) return "";
            // 目录必须真实存在，否则视为无更新（防止手动删目录后指针悬空）
            if (!new File(otaRoot, s).isDirectory()) return "";
            return s;
        } catch (Throwable t) {
            return "";
        }
    }

    /** 读取某版本的完整清单；不存在返回 null */
    public static Manifest readManifest(File otaRoot, String version) {
        try {
            File f = new File(new File(otaRoot, version), "_manifest.json");
            if (!f.isFile()) return null;
            return parseManifest(readText(f));
        } catch (Throwable t) {
            return null;
        }
    }

    /** 回滚：删掉 current 指针与全部版本目录，下次启动回到内置 assets */
    public static void rollback(File otaRoot) {
        try {
            File f = new File(otaRoot, CURRENT);
            if (f.exists()) f.delete();
            File[] kids = otaRoot.listFiles();
            if (kids != null) {
                for (int i = 0; i < kids.length; i++) {
                    deleteTree(kids[i]);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    /** 保留 current 与上一版（回滚用），清理更早的目录与残留暂存 */
    public static void prune(File otaRoot, String keep, String keepToo) {
        File[] kids = otaRoot.listFiles();
        if (kids == null) return;
        for (int i = 0; i < kids.length; i++) {
            File k = kids[i];
            String name = k.getName();
            if (CURRENT.equals(name)) continue;
            if (name.startsWith(".tmp-")) {
                deleteTree(k);
                continue;
            }
            if (!k.isDirectory()) continue;
            if (name.equals(keep) || name.equals(keepToo)) continue;
            deleteTree(k);
        }
    }

    // ---------------------------------------------------------------- 文件工具

    public static void writeText(File f, String text) throws IOException {
        File dir = f.getParentFile();
        if (dir != null && !dir.exists() && !dir.mkdirs()) throw new IOException("mkdirs " + dir);
        File tmp = new File(f.getAbsolutePath() + ".tmp");
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(text.getBytes("UTF-8"));
            out.flush();
        } finally {
            try { out.close(); } catch (Throwable ignored) {}
        }
        if (f.exists() && !f.delete()) throw new IOException("delete " + f);
        if (!tmp.renameTo(f)) throw new IOException("rename " + tmp);
    }

    public static String readText(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
            return new String(bo.toByteArray(), "UTF-8");
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
        }
    }

    public static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (int i = 0; i < kids.length; i++) deleteTree(kids[i]);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static void copyTree(File from, File to) throws IOException {
        if (from.isDirectory()) {
            if (!to.exists() && !to.mkdirs()) throw new IOException("mkdirs " + to);
            File[] kids = from.listFiles();
            if (kids != null) {
                for (int i = 0; i < kids.length; i++) copyTree(kids[i], new File(to, kids[i].getName()));
            }
        } else {
            FileOutputStream out = new FileOutputStream(to);
            FileInputStream in = new FileInputStream(from);
            try {
                copy(in, out, null);
            } finally {
                try { in.close(); } catch (Throwable ignored) {}
                try { out.close(); } catch (Throwable ignored) {}
            }
        }
    }

    public static String human(long bytes) {
        if (bytes < 1024) return bytes + "B";
        if (bytes < 1024 * 1024) return String.format(java.util.Locale.US, "%.1fKB", bytes / 1024d);
        return String.format(java.util.Locale.US, "%.1fMB", bytes / 1024d / 1024d);
    }
}
