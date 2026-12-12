# 食品安全标签

Cloudflare Pages + Pages Functions + D1。界面不带预置账号、企业或批次；注册者创建企业空间并成为管理员，企业资料和批次由用户填写。

## 配置 Cloudflare

1. 在 Cloudflare 创建 D1 数据库，例如 `food-safety-label-db`。
2. 打开 D1 的 Console，执行 `migrations/0001_init.sql` 的全部内容。
3. 打开 Pages 项目 Settings → Functions → D1 database bindings，新增绑定：变量名 `DB`，数据库选择刚创建的 D1。
4. 重新部署 Pages。

构建设置使用 Framework preset `None`，Build command `exit 0`，Build output directory `.`，Root directory 留空。

## 当前实现

- 注册/登录由 Pages Functions 处理；密码使用 PBKDF2 哈希，登录会话使用 HttpOnly、Secure、SameSite=Lax Cookie。
- 企业空间、批次和质检记录写入 D1，查询按当前成员组织隔离。
- 企业管理员录入批次、提交审核并发布公开溯源链接；质检员可登记质检记录。
- 管理员可邀请成员并分配录入、质检或只读角色；邀请链接 72 小时有效。成员设置自己的密码后加入企业。
- 企业审计记录保存批次创建、提交、发布和接受邀请等事件。
- 首次启动无任何样本数据。由你注册管理员后自行填写。

备份压缩包内的旧账号和 SQL 记录没有迁移。注册登录前必须完成 D1 建库和 `DB` 绑定；仅部署静态文件时 API 不会工作。
