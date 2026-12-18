# Pleiad Canvas

[English](README.md) | **简体中文**

Pleiad Canvas 是一款面向电商与内容营销场景的本地多 Agent 视觉创作工作台。从商品实拍图与结构化品牌规范出发，通过并行子 Agent 完成视觉锚点提取、双渠道合规文案撰写与独立视觉审稿自检，并在底图与文字图层解耦的编辑器中实时微调排版，最终一键打包导出全套成图、文案与清单 ZIP。基于 [Pleiad SDK](https://github.com/RyzeAngler/Pleiad) 构建。

## 演示视频

https://github.com/user-attachments/assets/8026b085-1fcf-4055-9466-2c0a10e58081

### 端到端实战效果：手机实拍原图 → 成套上新视觉与文案

<p align="center">
  <img width="1920" height="940" alt="Pleiad Canvas 实战前后对比：手机实拍原图生成可编辑电商主图与小红书封面" src="https://github.com/user-attachments/assets/eb3f5cda-19dc-439d-99b2-8fad20f66c3a" />
</p>

### 核心工程与交互亮点

<table>
  <tr>
    <td width="50%">
      <img alt="统一 Launchpad 创作入口与项目创作设定" src="https://github.com/user-attachments/assets/c85247c2-d52a-4f3a-9fc3-f8c37d2a2313" />
      <br />
      <strong>1. 统一 Launchpad 与合规护栏</strong> — 显式区分「商品原图 / 风格参考 / 人物参考」，支持一键套用上新模板，并在发起前锁定已核实商品信息与品牌禁用红线。
    </td>
    <td width="50%">
      <img alt="视觉核对子 Agent 提取商品与风格锚点" src="https://github.com/user-attachments/assets/fd24e7ec-b5d5-4919-86f0-942e765bc537" />
      <br />
      <strong>2. 商品与风格视觉锚点子 Agent</strong> — 自动分析实拍细节（深琥珀玻璃瓶、黑色竖纹螺纹旋盖而非滴管）、光影材质、安全留白区及防变形风险清单。
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img alt="独立视觉审稿子 Agent 捕获比例偏差并触发重绘复审" src="https://github.com/user-attachments/assets/7765d458-e62c-4ddc-8e08-ae182b89cf23" />
      <br />
      <strong>3. 独立视觉审稿自检闭环</strong> — 审稿子 Agent 自动检查成品预览，捕获初版瓶身比例偏差（<code>FAIL</code>）后自动触发重绘底图并复审通过，避免不合格素材流出。
    </td>
    <td width="50%">
      <img alt="底图与文字图层解耦的非破坏式 Pillow 排版编辑器" src="https://github.com/user-attachments/assets/4ae39348-9139-4924-aa60-4c9388181033" />
      <br />
      <strong>4. 非破坏式文字图层编辑器</strong> — 文字层与生成底图彻底解耦，通过确定性 Pillow 引擎实时调整字号、配色与位置预设并支持撤销，无需重绘底图即可一键导出整套 ZIP。
    </td>
  </tr>
</table>

## 快速开始

运行环境：macOS、Python 3.12、`uv`，以及 Node.js 22 LTS（22.13 及以上）或更新的 LTS 版本（含 npm）。本地环境已在 Apple Silicon 上验证，模型 API 密钥通过 macOS Keychain 安全存储。

克隆仓库并安装启动：

```bash
git clone https://github.com/RyzeAngler/pleiad-canvas.git
cd pleiad-canvas
(cd backend && uv sync --locked)
npm --prefix frontend ci
npm --prefix frontend run build
(cd backend && uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 10)
```

浏览器打开 [本地工作台](http://127.0.0.1:8000)。

### 模型配置

在 [模型设置](http://127.0.0.1:8000/admin/models) 中分别为以下三路角色填写服务地址、准确模型 ID 与 API Key，运行连通性自检后点击「保存并启用」：

| 角色 | 必需能力 |
| --- | --- |
| 文本模型（Text） | 对话规划与工具调用 |
| 视觉模型（Vision） | 商品/参考图理解与成品视觉审查 |
| 图片模型（Image） | 场景图生成及参考图局部编辑 |

开启对话至少需要启用文本模型。支持 OpenAI 兼容接口与火山引擎方舟（Volcengine Ark），连通性测试与创作请求会产生对应模型服务商费用。

## 核心功能

- **结构化商品项目设定**：沉淀商品原图、独立人物/风格参考、已核实商品事实、品牌合规禁忌与默认视觉提示词；支持 PNG / JPEG / WebP（单图上限 25 MiB / 2000 万像素）。
- **细粒度需求控制与交互澄清**：在输入框随时切换人物模式、目标渠道、叠字方式与画幅比例；当 Agent 需要决策时，在同一对话流内直接回复澄清卡片或补传参考图。
- **全链路可追溯多 Agent 协作**：实时追踪主控与子 Agent 进度，随时点开工作记录抽屉回看视觉核对、文案撰写与审稿结论；支持按版本引用成图并通过点选/框选标注精确返修。
- **独立图文精修与一键导出**：独立修改发布正文与画面叠字图层，支持单张 PNG 下载或一键打包导出包含成品图、文案与 `manifest.json` 清单的整套 ZIP。

项目数据与图片默认保存在仓库内 `data/` 目录（可通过 `CANVAS_DATA_DIR` 自定义工作目录，单目录同一时间仅支持一个服务进程）。

## 系统架构

```mermaid
flowchart LR
    subgraph Local["本地运行环境"]
        Browser["浏览器<br/>React 工作台"]
        App["FastAPI 服务<br/>Pleiad 多 Agent 运行时"]
        Data[("SQLite 与本地文件存储")]
    end
    Models["外部模型 API<br/>文本 / 视觉 / 图片"]

    Browser -->|"HTTP/JSON"| App
    App -->|"SSE 实时推送"| Browser
    App <-->|"持久化读写"| Data
    App -->|"模型推理调用"| Models
```

默认配置由后端直接托管编译后的前端产物。完整系统与容器视图见 [C4 架构文档](docs/ARCHITECTURE.md)。

## 本地开发与验证

保持后端运行在 8000 端口，另开终端启动 Vite 开发服务器（自动代理 `/api`）：

```bash
bash scripts/dev.sh
```

Vite 运行于 `http://127.0.0.1:5173` 并自动将 `/api` 代理至 8000 端口的 FastAPI。写请求接口需从 `/api/v1/session` 读取 CSRF Token 并通过 `X-Canvas-CSRF` 请求头传递，完整接口文档见 [本地 OpenAPI 文档](http://127.0.0.1:8000/docs)。

| 目录 | 说明 |
| --- | --- |
| [`backend/src/app`](backend/src/app) | FastAPI 服务（`main.py`、`core/`、`integrations/`、`agents/`、`domains/`）、SQLite/PostgreSQL 持久化与 Pillow 渲染 |
| [`backend/tests`](backend/tests) | 真实数据库集成测试、单元测试、Polyfactory 工厂、黄金样本与评估脚本 |
| [`frontend/src`](frontend/src) | Feature-Based React 19 + TypeScript 工作台（`app/`、`client/`、`components/`、`hooks/`、`lib/`、`features/`） |
| [`frontend/src/client`](frontend/src/client) | 自动生成的 OpenAPI / 事件契约与 TypeScript 类型定义 |
| [`contracts`](contracts) | 导出的 OpenAPI 与事件 JSON Schema 契约 |
| [`scripts`](scripts) | 自动化开发与契约脚本（`dev.sh`、`gen-client.sh`、`prestart.sh`） |
| [`perf`](perf) | 热点倾斜灌库脚本与 k6 压测门禁 |

HTTP 或事件模型变更后重新生成前后端契约：

```bash
bash scripts/gen-client.sh
```

在仓库根目录执行全量质量检查：

```bash
(cd backend && uv run pytest -v && uv run ruff check src tests && uv run pyright)
(cd frontend && npm run lint && npm run typecheck && npm run contracts:check && npm test && npm run build)
```
