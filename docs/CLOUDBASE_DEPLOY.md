# 腾讯 CloudBase 云托管部署指南

本文档说明如何将 **Pleiad Canvas**（FastAPI 多 Agent 服务 + React 产品首页与工作区）部署到腾讯云开发 **CloudBase 云托管（CloudRun）**。

## 1. 架构与账号权限

服务采用单容器同源部署：FastAPI 同时托管编译后的 React 静态资源与 `/api/v1/*` 接口，并通过 HttpOnly 签名 Cookie 完成会话鉴权。

| 角色 | 工作区能力 | 模型设置 | 模型积分 |
| --- | --- | --- | --- |
| **访客体验账号 (`guest`)** | 可访问完整 Launchpad 与项目工作区，可新建、上传、对话、批注、编辑图层、重命名项目并导出 ZIP | 可读取三个模型角色、启用/草稿状态与测试明细；服务地址脱敏；不可保存、测试、停用或切换配置 | 使用 `CANVAS_GUEST_CREDITS` 的持久额度 |
| **工作区管理员 (`admin`)** | 与访客相同的完整工作区能力 | 可读取和修改完整模型配置与凭据 | 无限制 |

访客进入 `/admin/models` 时，后端会对活动配置和草稿配置的 `base_url` 做确定性脱敏；SSE 推送的模型快照同样脱敏。只有管理员能收到原始服务地址并调用 `/api/v1/admin/*` 写接口。

未登录用户访问根路径 `/` 时看到产品首页；点击「登录工作台」后，由 `POST /api/v1/auth/login` 签发会话 Cookie。

## 2. 模型积分与持久化

积分账本随项目保存在所选的数据库中。默认 SQLite 数据库位于 `CANVAS_DATA_DIR` 下，需要持久化的本地磁盘或块存储，并支持 SQLite WAL 所需的文件锁与共享内存。CloudBase COS/CFS 挂载不适合承载运行中的 SQLite 数据库。使用相同数据库重新部署或重启后，访客已使用的额度会保留。

- `CANVAS_GUEST_CREDITS`：访客账号总额度，默认 `100`。
- `CANVAS_CREDIT_COST_TURN`：每次新对话或补充说明扣除的积分，默认 `10`。
- `CANVAS_CREDIT_COST_IMAGE`：每张生成或编辑图片扣除的积分，默认 `20`。
- 三项配置均为非负整数；管理员不受额度限制。
- 对话扣费与执行记录写入同一个数据库事务，重复 `command_id` 不会重复扣费。
- 新对话与补充说明的 HTTP 入口会在余额不足时返回 `402 insufficient_credits`。
- 图片计划与受理工具会返回 `status: limited` 和 `code: insufficient_credits`，并且不会发起外部图片模型请求。
- 额度不足只阻止新的模型创作，项目浏览、图文编辑与 ZIP 导出仍然可用。

### 可选 PostgreSQL

配置 `CANVAS_DATABASE_BACKEND=postgresql` 后，项目、模型配置、积分、事件、会话及协作日志写入 PostgreSQL。`CANVAS_DATABASE_URL` 使用标准 PostgreSQL 连接字符串，需指定数据库名。连接超时默认 5 秒，可通过连接字符串中的 `connect_timeout` 或服务端环境变量 `PGCONNECT_TIMEOUT` 设置。`CANVAS_DATABASE_SCHEMA` 默认是 `pleiad_canvas`，支持小写字母、数字和下划线，须以小写字母或下划线开头，最长 63 个字符，并避开 `pg_` 前缀。应用启动时创建所需表，请预先提供目标 schema 的建表权限，或提供创建 schema 的权限。

CloudBase 共享型 PostgreSQL 通过平台 SDK 或网关访问。此模式需要从云托管服务网络访问支持 PostgreSQL 协议直连或会话级连接池的实例，连接字符串通过服务端环境变量注入。凭据使用专用服务账号，通过私网连接，并按数据库提供方要求配置 TLS。启用登录时，必须配置稳定的 `CANVAS_SESSION_SECRET`。使用文件密钥库时，部署环境应持续提供用于现有凭据的同一个 `CANVAS_CREDENTIAL_SECRET`。

素材、导出文件及加密模型凭据仍保存在 `CANVAS_DATA_DIR` 挂载卷。切换到新的 PostgreSQL schema 会从空库启动，已有 SQLite 文件保留在原路径。

每个工作目录和 PostgreSQL schema 同时只能由一个 Canvas 进程运行。部署设置为单实例、单 worker。发布或故障恢复时，部署方需要确认旧实例已停止，再启动替代实例。启动时已有进程持锁会报错。运行中检测到失锁后，后台调度会停止，API 与健康检查返回 `503`，直到应用重启。

## 3. Linux 容器兼容说明

- **非 macOS 密钥存储**：在 Linux 容器中（或设置 `CANVAS_CREDENTIAL_BACKEND=file`），后端使用加密文件密钥库（PBKDF2-HMAC-SHA256 + Encrypt-then-MAC，文件权限 `0600`）替代 macOS Keychain。
- **反代与同源校验**：服务端识别 CloudBase 边缘网关注入的 `X-Forwarded-Proto` 与 `X-Forwarded-Host`，确保 HTTPS 下的同源 CSRF 校验与 `Secure` Cookie 正常工作。
- **中文排版渲染**：`Dockerfile` 内置 `fonts-noto-cjk` 字体包，保证 Pillow 确定性图文排版在 Linux 容器中正常渲染中文。
- **健康检查**：免鉴权探针 `GET /api/v1/health` 返回 `{"status": "ok"}`。

## 4. CloudBase 云托管配置

1. 进入腾讯云开发控制台 -> **云托管** -> 新建服务（例如 `pleiad-canvas`），部署方式选择 **本地代码 / Git 仓库 + Dockerfile**。
2. 设置构建与运行参数：
   - **Dockerfile 路径**：`Dockerfile`
   - **监听端口**：`8000`
   - **健康检查路径**：`/api/v1/health`
   - **实例规格**：建议至少 `1 核 2 GB`
   - **最大实例数**：设为 `1`，让一个实例持有工作区与调度权
   - **最小实例数**：按需预览设为 `0`。设为 `1` 可让服务常驻并减少冷启动，会产生持续运行费用
3. 将持久化工作目录挂载到 `/app/data`。运行 SQLite 模式时需使用支持 WAL 的本地磁盘或块存储。使用 PostgreSQL 模式时，此目录保存素材、导出文件与加密模型凭据，需要支持文件锁和原子重命名。
4. 参照 [`.env.cloudbase.example`](../.env.cloudbase.example) 设置环境变量：
   - `CANVAS_AUTH_ENABLED=true`
   - `CANVAS_ADMIN_USERNAME` / `CANVAS_ADMIN_PASSWORD` / `CANVAS_ADMIN_NAME`
   - `CANVAS_GUEST_USERNAME` / `CANVAS_GUEST_PASSWORD` / `CANVAS_GUEST_NAME`
   - `CANVAS_GUEST_CREDITS` / `CANVAS_CREDIT_COST_TURN` / `CANVAS_CREDIT_COST_IMAGE`
   - `CANVAS_SESSION_SECRET` / `CANVAS_CREDENTIAL_SECRET`（使用不同的高强度随机字符串）
   - `CANVAS_ALLOWED_HOSTS`（填入 CloudBase 域名或精确自定义域名）
   - `CANVAS_CREDENTIAL_BACKEND=file`
   - `CANVAS_DATA_DIR=/app/data`

管理员变量默认值依次为 `admin`、`pleiad-admin`、`管理员`；访客变量默认值依次为 `guest`、`pleiad-guest`、`体验账号`。线上应替换默认密码，`CANVAS_GUEST_PASSWORD` 设为空字符串会禁用访客账号。

## 5. 本地验证生产镜像与权限

```bash
npm --prefix apps/web run build
CANVAS_AUTH_ENABLED=true \
CANVAS_ADMIN_USERNAME=admin \
CANVAS_ADMIN_PASSWORD=your-admin-pass \
CANVAS_GUEST_USERNAME=guest \
CANVAS_GUEST_PASSWORD=your-guest-pass \
CANVAS_GUEST_CREDITS=100 \
CANVAS_CREDIT_COST_TURN=10 \
CANVAS_CREDIT_COST_IMAGE=20 \
CANVAS_DATA_DIR=/tmp/pleiad-canvas-data \
uv run uvicorn canvas.bootstrap.app:create_app --factory --host 127.0.0.1 --port 8000
```

浏览器打开 `http://127.0.0.1:8000`，分别验证：

1. 访客能使用完整工作区，顶部和账号菜单显示剩余积分。
2. 访客能打开 `/admin/models`，但服务地址已脱敏，输入与所有写操作不可用。
3. 管理员能编辑模型配置，账号菜单显示模型积分无限制。
4. 访客余额不足时无法继续发起模型创作，但仍能浏览项目、编辑图文并导出 ZIP。
5. 重启同一个 `CANVAS_DATA_DIR` 后，访客积分余额保持不变。
