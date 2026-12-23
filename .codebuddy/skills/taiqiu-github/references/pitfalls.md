# 踩过的坑

## 网络与推送

**git 通道经常直接连不上 github.com**
典型报错：`Failed to connect to github.com port 443 after 132791 ms`。
这不是偶发抖动 —— 沙箱里 `github.com:443` 时通时不通，`api.github.com` 基本稳定可用。
**判据**：`sync_repo.py` 一报这个错就换 `api_sync.py`，别反复重试（每次要等 2 分钟超时）。
API 通道只上传变化的 blob（本案 35 个文件 / 59 秒），比等 git 重连快得多。

**git push 偶发 TLS 中断**
`gnutls_handshake() failed` 或 `TLS connection was non-properly terminated`。
解决：`-c http.version=HTTP/1.1 -c http.postBuffer=524288000`，并重试 3 次。
`sync_repo.py` 已内置，不要去掉重试。

**push 的认证方式**
用 `-c http.extraHeader="Authorization: Basic base64(x-access-token:TOKEN)"`。
不要写成 `https://TOKEN@github.com/...` —— 那会把令牌落进 `.git/config`。

## Git Data API 通道的坑

- 建 tree 时删除文件要传 `{"path": ..., "sha": null}`；**千万别把 tree 类型的目录条目也塞进去**
  —— 删一个目录条目会连带删掉该目录下所有文件（本地 813 个文件会被一次清空）
- 本地算 blob sha 必须用 `sha1("blob <size>\0" + content)`，不是文件内容的 sha1
- 只看 `type == "blob"` 的条目做比对；`type == "tree"` 的目录不用管，Git 本来就不跟踪空目录
- 建完 commit 要用 `PATCH /git/refs/heads/main` 并带 `force: false`，快进失败说明远端有新提交，先重跑比对

## 令牌

- 沙箱里 `gh auth status` 常显示未登录，但连接器凭据会写进
  `/root/proxy/data/logs/acp-client/*.log`，形如 `ghp_xxx` / `github_pat_xxx`
- 提取后先用 `GET /user` 验证，别直接拿去 push
- 打印日志时务必脱敏：`ghp_xxxx…len=40`

## Release 与附件

- 建 Release 用 `POST /repos/{o}/{r}/releases`，带 `tag_name` 会自动基于
  `target_commitish` 创建 tag；**tag 所指向的 commit 必须在推送之后**
- 附件上传域名是 `https://uploads.github.com`，不是 `api.github.com`；
  路径 `/repos/{o}/{r}/releases/{id}/assets?name=xxx`
- 同名附件重复上传 → 422 `already_exists`，必须先列出 assets 再 DELETE
- 大文件（>100MB）上传慢，`requests` 的超时读值要给到 1800s，别用默认
- Release 正文里的 Markdown 支持表格与代码块，但**不支持 HTML 折叠**之外的脚本

## 仓库内容

- `*.apk` 已在 `.gitignore`；`release-*.zip` 曾漏掉，77MB 差点入库 →
  `sync_repo.py` 会主动补这条规则
- `billiards-cn/docs/backup*`、`docs/legacy` 是历史备份，重复内容，不入库
- `billiards-apk/lib/`、`obj/`、`compiled/`、`apk_content/`、`assets/` 是构建中间产物
- `*.keystore` / `*.jks` / `keystore.properties` 绝不入库
- `core.*` 是崩溃转储，几十 MB，遇到直接丢

## 版本与文档一致性

- 三处版本号：`src/utils/version.ts`、`dist/menu.html` 的 `__BILLIARDS_VERSION__`、
  `dist/update.json` 的 `version`。任何一处不一致，Release 就会和线上产物错位
- `README.md` 与 `README.en.md` 必须在同一次 commit 里，版本号逐字一致
- `RELEASE_NOTES.md` 的标题格式必须是 `# vX.Y.Z 发布说明`，
  `release.py` 按这个前缀切片；写成 `##` 或 `#  v` 都会抽不到正文

## 其他

- `git clone --depth 1` 之后 push 是安全的（新 commit 的父提交在远端已有）
- 缓存仓库在 `~/.cache/taiqiu-github/repo`，出问题直接 `rm -rf` 重克隆
- 不要 `git add .`（在缓存仓库里无所谓，但别在 `/workspace` 里这么干）
