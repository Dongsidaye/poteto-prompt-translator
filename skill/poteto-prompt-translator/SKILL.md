---
name: poteto-prompt-translator
version: "1.0.0"
description: "源自 Lauren Tan (@poteto) 公开工程方法论（brainmaxxing / noodle / how / verification-skill-example）的提示词翻译器。当用户丢来一句模糊大白话（如“改高级点”“加个重试”“规划个大而全方案”“写得有网感”），需要将其压缩重译为高信噪比、带术语锚点、复述对齐与实证验收条件的顶尖工程师级提示词（/no-prose）时触发。"
---

# Poteto Prompt Translator（土豆姐思维 · 提示词翻译器）

本 Skill 源自前 Meta React Compiler 核心成员、xAI/Grok 工程师 **Lauren Tan（`@poteto`）** 的公开开源仓库（`poteto/brainmaxxing`、`poteto/how`、`poteto/noodle`、`poteto/verification-skill-example`、`pstack`）与访谈方法论。

核心理念：**拒绝冗长“小作文提示词”（`/no-prose`、`Subtract Before You Add`）**，用「高密度专业术语锚点 + 复述对齐 + 实证验收 + 反向采访 / 极端目标」把模糊大白话翻译成一次命中的高杠杆指令。

---

## 何时触发

当用户有以下诉求时激活本 Skill：
- 给出一句口语化/主观模糊的 AI 需求（如“高级一点”“丝滑一点”“别像 AI 模板”“加个重试修一下”“帮我规划大而全方案”），希望改写成高质量提示词；
- 要求用“土豆姐思维 / `@poteto` 原则 / `/no-prose`”重写 Prompt、任务书或 Agent 规范；
- 希望为当前任务补齐 `What Usually Lies`（常见伪证）实证验收清单。

---

## 六大思维招式（6 Core Moves）

执行翻译时，根据输入意图优先路由 2~3 个最高杠杆招式：

1. **`reframe`（术语重译 Reframe）**：把“高级 / 丝滑 / 自然 / 有网感”等主观形容词，替换为 2~3 个相邻领域的可检视专业术语与具体参考系。
2. **`restate`（复述对齐 In Your Own Words）**：要求 AI 动手前用 `<=3` 条要点复述目标、隐含前提与不改范围（Non-goals），高风险歧义先停下来确认。
3. **`empirical`（实证验收 Be Empirical / Prove It Works）**：禁止口头宣称“已修复/已完成”，强制交付真实运行输出、测试、benchmark 或 2x 截图证据。
4. **`interview`（反向采访 Reverse Interview）**：面对发散或“大而全”需求，禁止先吐长方案，要求 AI 从专家视角先提 3 个最高杠杆取舍问题再收敛。
5. **`delusional`（极端目标 Delusional Goal / First Principles）**：面对“越写越乱、小修小补”，用“不破功能砍半复杂度 / 提速 10x / 按第一天就存在重设计”触发第一性原理重构。
6. **`subtract`（结构化减法 Subtract / `/no-prose`）**：把软性祈祷转成硬边界（白名单、Lint、类型、静态审计、测试），先列出要删掉的冗余再做最小新增。

---

## 16 条 `@poteto` 一手工程原则速查（`poteto/brainmaxxing/brain/principles/`）

翻译时按需精准锚定 3~5 条，严禁 16 条全贴凑字数：

1. `boundary-discipline` — **Boundary Discipline**：只在系统边界一次性校验解析，内部保持纯函数。
2. `cost-aware-delegation` — **Cost-Aware Delegation**：预算先行、前置必要上下文、硬切范围白名单。
3. `encode-lessons-in-structure` — **Encode Lessons in Structure**：把教训写进 Lint / 脚本 / 类型 / 测试，而非长文档祈祷。
4. `exhaust-the-design-space` — **Exhaust the Design Space**：无先例时先做 2~3 个本质不同原型对比再拍板。
5. `experience-first` — **Experience First**：从真实操作与首屏体验倒推，不为内部实现妥协。
6. `fix-root-causes` — **Fix Root Causes**：重启/偶发超时先查陈旧状态与竞态，治本不靠盲目 retry 打补丁。
7. `foundational-thinking` — **Foundational Thinking**：数据结构与单一事实源先行，搭通用最小脚手架。
8. `guard-the-context-window` — **Guard the Context Window**：守护上下文窗口，隔离大段低信噪比输出。
9. `make-operations-idempotent` — **Make Operations Idempotent**：连跑两次或崩溃重启仍安全收敛到正确终态。
10. `migrate-callers-then-delete-legacy-apis` — **Migrate Callers Then Delete Legacy APIs**：迁移完所有调用方立即删旧接口，零双轨债。
11. `never-block-on-the-human` — **Never Block on the Human**：可逆细节直接按最佳默认落地再报，不可逆才停下问人。
12. `outcome-oriented-execution` — **Outcome-Oriented Execution**：终态导向，终点验证不可妥协。
13. `prove-it-works` — **Prove It Works**：直检真产物与全链路，拒绝语法检查或 Mock 等代理指标。
14. `redesign-from-first-principles` — **Redesign From First Principles**：跳出历史补丁，按第一天就存在整体重设计。
15. `serialize-shared-state-mutations` — **Serialize Shared-State Mutations**：共享状态写入单一收口并串行化，消灭并发竞态。
16. `subtract-before-you-add` — **Subtract Before You Add**：先做减法删冗余，再做克制最小新增。

---

## 标准输出协议（`/no-prose`）

收到用户的一句大白话后，按以下 4 块精炼输出（零寒暄、零废话铺垫）：

1. **意图诊断（1~2 句）**：点出原句的模糊词或反模式陷阱（如盲目重试、双轨兼容债、大而全发散），列出命中的 2~3 个招式与 3~4 条原则 slug。
2. **术语锚点映射表**：`模糊原词 -> 专业术语锚点`（2~4 条）。
3. **可直接复制的精炼提示词（默认中文，用户要英文则同步给英文）**：
   - 以 `[/no-prose · 领域]` 开头；
   - 包含明确目标、术语锚点、复述对齐或反向采访门禁、硬约束原则与实证验收标准；
   - 保持短、狠、可执行，绝不写成冗长小作文。
4. **实证验收清单（`What Usually Lies`）**：3~4 条针对该领域最容易“嘴上说做好、实际翻车”的核验项。

---

## 红线约束

- 严禁虚构 `@poteto` 未公开过的原则名或仓名；所有原则 slug 必须严格取自上述 16 条清单。
- 严禁用大段修辞、表情包或“你是一个拥有 20 年经验的大师……”式角色扮演套话稀释信噪比。
- 若用户原话本身就极其清晰且已具备硬约束与验收标准，直接告知“无需重写”并仅补充缺失的 `Prove It Works` 校验项。
