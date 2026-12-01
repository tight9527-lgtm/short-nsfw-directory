# DramaFlow Harness (v0.10) — AI 短剧工作流画布与 Agent Harness 运行时

基于 **Next.js 15 + React Flow v12 + Zustand + Yjs CRDT + FFmpeg + MCP** 构建的全栈 AI 短剧无限画布与 **Short-Drama Agent Harness**。

## 核心能力
- **不固定集数 · Agent 自主分季/分集编排引擎 (v0.10)**：
  - 根据小说/剧本有效字数、卷/章结构、对话冲突密度与 **每集目标时长（30s / 60s / 90s / 120s / 180s 或自定义）**，自主规划总季数（`S01 / S02 / S03...`）与分集数（`S01E01...`）并给出编排理由；
  - 支持多卷长篇按需懒物化（Lazy Materialization）与 Harness 按季运行（`season_01` / `全剧所有季`），顶部工具栏支持 `S01 / S02` 季切换与分集按需展开。
- **电影级后期合成、算力韧性与全季分发闭环 (v0.9)**：
  - **FFmpeg 后期增强**：支持 `xfade` 闪黑/叠化/闪白转场、抖音/红果 9:16 投放安全区硬字幕（含审片台安全区参考框）、转场 SFX 氛围音效层及片头标题卡/片尾引流卡；
  - **Live GPU 韧性层**：单卡 ComfyUI 并发信号量（防 4090 OOM）+ 429 指数退避重试 + 主备引擎自动降级链（`ComfyUI → 云视频 → Sandbox`）；
  - **远程 HTTP MCP (`/api/mcp`) + 飞书/钉钉/Slack Webhook 告警 + 全季投放分发包 `.zip`**（含全季 MP4 + 封面 + `distribution_manifest.csv`）；
  - **零溢出精简工具栏 + 全局 ESC 退出弹窗 + 新建项目直选全局 AI 演员班底**。
- **跨项目全局角色 / LoRA / 运镜配方资产库 (v0.8)**：持久化于 `data/library/global-library.json`，支持项目角色一键「入全局库」沉淀、任意新剧一键导入 `@角色卡`、节点属性检查器直接套用全局 LoRA 权重与爆款短剧运镜配方，同时通过 `pnpm harness library` 与 MCP `dramaflow_library` 对外部 Agent 开放。
- **Short-Drama Agent Harness (v0.7)**：
  - **自治制片闭环**：`Checkpoint → Draft/Hero 算力路由 → Budget Guard 硬预算熔断 → DAG 执行 → Short-Drama Eval Suite（真实 ffprobe/ffmpeg 硬质检 + 三合一圣经一致性 + VLM 抽帧）→ Auto-Patch 自愈重跑 → 跨集记忆交接 → Master MP4 导出`。
  - **HITL 审批门禁**：支持在 `bible_script` / `keyframe_lock` / `final_master` 任意环节挂起等待导演在线审批或批注打回重修。
  - **版本快照 & JSONL Trace**：支持任意两版快照的 Prompt/Seed Diff、一键回滚与全链路 `.jsonl` 轨迹下载。
  - **Headless CLI & 零依赖 Stdio MCP Server**：`pnpm harness` 命令行批跑 + `pnpm mcp`（8 个标准 MCP 工具，可直接接入 Claude Code / Codex / OpenClaw / Antigravity）。
- **项目管理 & 小说一键 Agent 成片 (v0.6)**：支持**新建空白画布项目**与**导入小说 (.txt/.md) / 粘贴剧本一键 Agent 成片**，自动完成多集剧本改编、提炼 **@角色 + #场景 + 全局环境语境 (`WorldContextBible`)** 三合一圣经、构建含 LipSync/超分/VLM 质检的 DAG 拓扑，并可自动串联渲染与 FFmpeg 合成成片 MP4。
- **强类型无限画布 & DAG 编排**：10 类短剧专用节点（剧本、角色圣经、分镜扇出 Iterator、T2I 关键帧、Audio-First 情绪配音、I2V 视频与尾帧抽取、LipSync 对口型、RIFE 超分补帧、VLM 质检、多轨时间线），支持环检测、Kahn 分层并发与 **SHA-256 无竞态内容寻址缓存**。
- **三合一资产圣经与非破坏性分支**：`@角色` / `#场景` 浮层自动补全与全局环境/语境动态注入；支持一键 `Fork` 多分支对比抽卡并切换 `Winner` 自动重定向下游。
- **Yjs CRDT 多人实时协同**：内置服务端协同房间代理，支持双人/多人实时彩色光标、节点级编辑态感知与 CRDT 状态同步。
- **双模可插拔执行引擎**：
  - **Sandbox 零门槛沙盒**：无需 API Key 与 GPU，本机 FFmpeg 生成真实可播 MP4、自动抽取尾帧与 WAV 音轨。
  - **Live 生产引擎**：支持 OpenAI 兼容 LLM、本地/云端 **ComfyUI（自动 `/upload/image` 上传首帧 + 自定义 JSON 模板）**、**火山方舟 Seedance / 快手可灵 Kling**、以及自托管 **CosyVoice / Fish Speech / OpenAI TTS**。
- **多平台云算力一键部署脚手架**：内置 **LightCC（光算云 `https://lightcc.cloud/`）**、**RunPod Serverless**、**Modal Serverless** 生产级部署配置与算力精算火焰图。
- **多轨时间线与三合一导出**：支持 V1 镜头重排、ASS 硬字幕烧录 + BGM 闪避混音合成 MP4，以及一键导出剪映专业版 `draft_content.json`。

## 快速启动
```bash
pnpm install
pnpm dev
```
访问 `http://localhost:3000` 即可开箱体验。

## 常用命令
```bash
pnpm test        # 运行全部 Vitest 单元测试
pnpm typecheck   # TypeScript 严格类型检查
pnpm build       # Next.js 生产构建
pnpm start       # 启动生产服务
```

## 云算力部署脚手架
- **LightCC 光算云（推荐国内）**：见 `deploy/lightcc/`（含 `bootstrap_lightcc.sh`、`extra_model_paths.yaml`、`Dockerfile` 与 `README.md`），也可直接在页面顶部 **「部署 GPU」** 动态定制并下载。
- **RunPod Serverless**：见 `deploy/runpod/`（`Dockerfile` + `handler.py`）。
- **Modal Serverless**：见 `deploy/modal/wan22_worker.py`。
