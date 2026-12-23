# 发布后 Check List（每次发布必跑）

> 目的：杜绝「更新失败」类问题。历史上多次发布后用户端报
> `size header mismatch` / `HTTP 404 / 可能是网络问题`，根因都是
> **OTA 清单里的条目与实际文件脱节**。本清单把这些坑固化成强制核对项。

## 一键执行

```bash
# 在发布完成后，对本次版本号执行：
VER=<本次版本>
bash <repo>/.codebuddy/skills/taiqiu-release/scripts/verify-live.sh "$VER"       # 直链实测（抽样）
python3 <repo>/.codebuddy/skills/taiqiu-release/scripts/check-manifest.py "$VER" # 清单全量一致性（必跑）
```

> `publish.sh` 已在步骤 8.5 自动调用 `check-manifest.py` 作为门禁，失败即中止。
> 但**手动重发、只重打 ZIP、或只刷新清单**时不会走一键脚本，此时必须手动跑这两条。

## A. 清单全量一致性（最关键，防 404 / size mismatch）

`check-manifest.py` 逐条核对，任何一项失败都**禁止视为发布成功**：

- [ ] 线上 `update.json` 与本地版本一致、文件表完全一致
- [ ] 清单每个条目本地 `dist/` 都存在，且 `size` + `sha1` 全量一致
      —— 抓「清单有、文件没有/改过」的幽灵与脱节条目
- [ ] 清单每个条目线上 HTTP 200（并发 HEAD）—— 抓「清单有、线上 404」
- [ ] 清单里没有 `_` 开头的临时/测试文件
      —— v1.23.40 的 `_scoretest.html` 就是这类，导致客户端反复 404
- [ ] 本地 `dist/` 应入清单的文件都已收录（无漏收，新装用户才不会下不到）

## B. 直链实测（verify-live.sh）

- [ ] 首页 / menu.html / play.html 均 HTTP 200
- [ ] `menu.html` 版本号 = 本次版本
- [ ] 首页下载链接 APK / ZIP 均指向本次版本
- [ ] `update.json` 200、版本正确、文件数与 dist 一致
- [ ] `ota-base.json` 200，`apk` 字段 name/size/sha1 与本地 APK 一致
- [ ] APK / ZIP 直链 200，字节数与本地**完全相同**
- [ ] 上一版 APK / ZIP 已 404（旧包下架）
- [ ] 抽样文件 SHA-1 与清单一致

## C. 三处版本号一致

- [ ] `dist/menu.html` 的 `__BILLIARDS_VERSION__`
- [ ] APK 文件名 `billiards-cn-vX.Y.Z.apk`
- [ ] `update.json` 的 `version`

## D. 历史上踩过的坑（发布前回头看一眼）

| 事故 | 根因 | 现在的防线 |
|---|---|---|
| v1.23.40 更新报 404 | 临时测试页 `_scoretest.html` 被扫进清单，文件却没投放 | `make-ota.js` 排除 `_` 开头文件 + `check-manifest.py` 全量校验 |
| size header mismatch | 改了前端样式却没重生成清单，size 脱节 | 一键脚本末尾强制重生成清单 + 全量校验 |
| 纯前端发布丢 `apk` 字段 | 无 APK 变化时清单缺重装包 | `make-ota.js` 兜底指向 dist 最新 APK + check 验证 apk 字段 |
| changelog 换行写坏 JS | 履历里真实换行进了字符串 | `new Function(src)` 语法门禁 + changelog-builder 格式门禁 |
| 首页全黑 | index.html 多一个 `</div>` 提前闭合 `.wrap` | `check-index-dom.js` 结构门禁 |
| 用户装完还是旧版 | 旧 APK 没删，下到旧包 | 投放时 `rm` 旧包 + verify-live 查旧包 404 |
| 下载页 404 | 下载链接版本号没随版本同步 | `sync-download-links.js` + verify-live 查链接版本 |

## E. GitHub 推送约束（2026-12-10 新增）

- **只在两种情况下推 GitHub**：① 本次升的是**大版本号**（major / minor，即 `x.Y.0` 或 `x.0.0`）；
  ② 用户**明确说**「推送 GitHub」。
- **patch 版本（x.y.Z+1）默认不推**，避免每个小版本都产生 commit / Release 打扰用户。
- 发布（本人 site + OTA）与推 GitHub 是两件事，不要因为「发布完了」就顺手推。
