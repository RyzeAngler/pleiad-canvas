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

积分账本保存在 `CANVAS_DATA_DIR` 下的 SQLite 数据库中，因此 CloudBase 必须将持久化存储卷挂载到 `/app/data`。重新部署或重启容器不会重置访客已经使用的额度。

- `CANVAS_GUEST_CREDITS`：访客账号总额度，默认 `100`。
- `CANVAS_CREDIT_COST_TURN`：每次新对话或补充说明扣除的积分，默认 `10`。
- `CANVAS_CREDIT_COST_IMAGE`：每张生成或编辑图片扣除的积分，默认 `20`。
- 三项配置均为非负整数；管理员不受额度限制。
- 对话扣费与执行记录写入同一个 SQLite 事务，重复 `command_id` 不会重复扣费。
- 新对话与补充说明的 HTTP 入口会在余额不足时返回 `402 insufficient_credits`。
- 图片计划与受理工具会返回 `status: limited` 和 `code: insufficient_credits`，并且不会发起外部图片模型请求。
- 额度不足只阻止新的模型创作，项目浏览、图文编辑与 ZIP 导出仍然可用。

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
   - **最小实例数**：建议 `1`，减少冷启动并保持单实例 SQLite 写入边界清晰
3. 挂载持久化存储卷到 `/app/data`，不要把积分账本或项目数据库放在容器临时层。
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
