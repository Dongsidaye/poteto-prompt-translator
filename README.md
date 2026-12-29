# Poteto Prompt Translator · 土豆姐思维提示词翻译器

> **把模糊大白话，翻译成高信噪比、自带专业术语锚点与实证验收标准的硅谷顶尖工程师级指令（`/no-prose`）。**  
> 100% 源自 **Lauren Tan（`@poteto`）** 一手开源方法论：`poteto/brainmaxxing`（16 条工程原则）、`poteto/how`、`poteto/noodle`、`poteto/verification-skill-example` 与 `pstack`。

在线体验（GitHub Pages）：`https://dongsidaye.github.io/poteto-prompt-translator/`

---

## 视觉与实机效果（2x Retina）

### 日间暖白画廊薄晶（默认） · 中文精炼态
![日间主工作台](docs/assets/home-light.png)

### 黑夜曜石薄晶 · English 输出态
![黑夜主工作台](docs/assets/home-dark.png)

### 一键直出 2x 高清对比图卡（小红书 `3:4` & 横版 `16:9`）
| 小红书竖版 `3:4`（1200×1600） | 横版 `16:9`（1920×1080） |
| :---: | :---: |
| ![小红书 3:4 对比图卡](docs/assets/share-card-3x4.png) | ![横版 16:9 英文对比图卡](docs/assets/share-card-16x9.png) |

---

## 为什么做这个工具？

很多时候我们脑子里明明有画面，却因为缺乏专业行话，只能对 AI 说「做得高级一点」「帮我把架构改顺一点」——结果 AI 默认吐出廉价模板，或者口头宣称「已完成」却藏着一堆 Bug。

与市面上把一句话扩写成 1000 字废话模板的“提示词扩写器”不同，本工具严格遵守 Lauren Tan 的 **`/no-prose`** 与 **`Subtract Before You Add`** 哲学：
- **不注水**：每一句增补都对应确定的专业术语锚点、对齐动作或实证验收。
- **可实证（`Prove It Works`）**：自动补全 `What Usually Lies` 检查清单，堵死 AI 口头糊弄的后门。
- **零配置直连本机 Agent（无需填任何 API Key！）**：
  - **本地运行 (`node server.mjs`)**：自动探测并调用本机已登录的 Agent CLI（优先 `agy` Antigravity，自动回退 `claude` / `codex`），零设置直接用真实 AI 按 `@poteto` 6 大思维招式 + 16 条工程原则量身翻译大白话。
  - **纯静态访问（GitHub Pages）**：无本地后端时自动切换内置规则引擎即时体验，绝不弹窗索要 API Key。

---

## 核心方法论地图

### 六大思维招式（自动路由 1~3 条）
| 编号 | 招式 | 解决什么卡点 |
| :--- | :--- | :--- |
| `M1` | **术语重译（Reframe）** | 把“高级/丝滑/好看”替换为相邻专业领域术语与具体参考系 |
| `M2` | **复述对齐（In Your Own Words）** | 动手前强迫 AI 用自己的话复述目标与隐含前提，防止跑偏 |
| `M3` | **实证验收（Be Empirical / Prove It Works）** | 禁口头自夸，指定真实输出、测试、benchmark 或 2x 截图验收 |
| `M4` | **反向采访（Reverse Interview）** | 需求模糊时让 AI 从专家视角反问 3 个高杠杆问题再收敛 |
| `M5` | **极端目标（Delusional Goal）** | 用“不破功能砍半复杂度/提速 10x”打破小修小补，触发第一性原理重构 |
| `M6` | **结构减法（Subtract / `/no-prose`）** | 把软性文档祈祷转成白名单/Lint/类型/测试硬约束，删掉冗余废话 |

### 16 条一手工程原则（内置检索抽屉，支持一键「+ 注入翻译」）
完整收录自 `github.com/poteto/brainmaxxing/brain/principles/`：
`Boundary Discipline` · `Cost-Aware Delegation` · `Encode Lessons in Structure` · `Exhaust the Design Space` · `Experience First` · `Fix Root Causes` · `Foundational Thinking` · `Guard the Context Window` · `Make Operations Idempotent` · `Migrate Callers Then Delete Legacy APIs` · `Never Block on the Human` · `Outcome-Oriented Execution` · `Prove It Works` · `Redesign From First Principles` · `Serialize Shared-State Mutations` · `Subtract Before You Add`

---

## 本地快速启动

零依赖（仅需 Node 18+），克隆后直接运行：

```bash
git clone https://github.com/Dongsidaye/poteto-prompt-translator.git
cd poteto-prompt-translator
node server.mjs
# 默认访问 http://127.0.0.1:5392/
# 可指定端口：node server.mjs --port 8080
```

运行自动化单测（8/8 覆盖离线路由、双语图卡断词与本地化、HTTP 安全边界）：

```bash
node --test tests/engine.test.mjs
```

---

## 安装同名 Agent Skill（Codex / Claude Code / Antigravity）

仓库已内置精炼版 `skill/poteto-prompt-translator/SKILL.md`，复制即可在日常对话中直接调用：

```bash
# 通用 Agents / Codex / Antigravity
cp -R skill/poteto-prompt-translator ~/.agents/skills/

# Claude Code
cp -R skill/poteto-prompt-translator ~/.claude/skills/
```

---

## 技术与设计细节

- **Apple Liquid Glass 昼夜双模**：暖白画廊日间薄晶（`#F6F3EC`）与曜石黑夜模式（`#161615`），严格遵循同心圆角几何 `R_inner = max(0, R_outer - padding)`，全站 0 原生 `<select>`，通过 Apple Liquid Glass 静态审计 0 告警。
- **WebGL2 (`#version 300 es`) 等离子光环 Orb**：1:1 复刻 React Bits `snoise3` 透明光环，响应输入与翻译节奏，静息态 0 FPS 休眠，内置 2D Canvas 降级。
- **Canvas 2x Retina 对比图卡引擎**：原生词元级换行 + 中文避头避尾标点排版，同步当前昼夜主题与中英语言。

## License

MIT
