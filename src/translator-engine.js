/**
 * Poteto Prompt Translator — Dual Translation Engine (Pure ES Module, Zero Deps)
 * (A) Offline High-Precision Routing Engine (zero API key required)
 * (B) Optional OpenAI-Compatible Deep LLM Engine with automatic graceful fallback
 */

import {
  DOMAINS,
  DOMAIN_BY_ID,
  MOVES,
  MOVE_BY_ID,
  PRINCIPLES,
  PRINCIPLE_BY_ID,
} from './poteto-kb.js';

const MAX_INPUT_CHARS = 4000;

/** Normalize user input safely at the system boundary */
export function normalizeInput(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim();
}

/** Detect domain from input text unless user explicitly locks a domain */
export function detectDomain(input, preferredDomain = 'auto') {
  const clean = normalizeInput(input);
  if (preferredDomain && preferredDomain !== 'auto' && DOMAIN_BY_ID[preferredDomain]) {
    return {
      id: preferredDomain,
      locked: true,
      confidence: 1,
      matchedKeywords: [],
    };
  }

  const lower = clean.toLowerCase();
  let bestId = 'fullstack';
  let bestScore = 0;
  let bestMatches = [];

  for (const domain of DOMAINS) {
    if (domain.id === 'auto') continue;
    const matches = [];
    let score = 0;
    for (const kw of domain.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        matches.push(kw);
        score += kw.length >= 3 ? 2 : 1.2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = domain.id;
      bestMatches = matches;
    }
  }

  if (bestScore === 0) {
    // Fallback heuristic: open-ended planning -> product; short copy -> writing; else fullstack
    if (/规划|想法|做什么|方案|需求/.test(clean)) {
      bestId = 'product';
    } else if (/写|改写|文案|标题|文章/.test(clean)) {
      bestId = 'writing';
    } else if (/页面|好看|高级|丝滑|界面|配色/.test(clean)) {
      bestId = 'frontend';
    } else {
      bestId = 'fullstack';
    }
  }

  return {
    id: bestId,
    locked: false,
    confidence: bestScore > 0 ? Math.min(0.98, 0.58 + bestScore * 0.08) : 0.52,
    matchedKeywords: bestMatches.slice(0, 6),
  };
}

/** Extract vague phrases and map them to concrete cross-domain technical anchors */
export function matchVagueTerms(input, domainId) {
  const clean = normalizeInput(input);
  const domain = DOMAIN_BY_ID[domainId] || DOMAIN_BY_ID.fullstack;
  const found = [];
  const seen = new Set();

  const scanList = (list) => {
    for (const rule of list || []) {
      rule.match.lastIndex = 0;
      if (rule.match.test(clean) && !seen.has(rule.raw)) {
        seen.add(rule.raw);
        found.push({
          raw: rule.raw,
          zh: rule.zh,
          en: rule.en,
        });
      }
    }
  };

  scanList(domain.vagueToPro);

  // Cross-domain fallback scan so mixed prompts still get sharp anchors
  if (found.length < 2) {
    for (const d of DOMAINS) {
      if (d.id === 'auto' || d.id === domainId) continue;
      scanList(d.vagueToPro);
      if (found.length >= 3) break;
    }
  }

  // If user wrote an already technical or neutral prompt, still offer structural anchors
  if (found.length === 0) {
    const defaultsByDomain = {
      frontend: {
        raw: '主观视觉目标',
        zh: '同心圆角几何 + 首屏信息层级 + 可量化渲染实证',
        en: 'concentric corner geometry + above-the-fold hierarchy + rendered 2x proof',
      },
      fullstack: {
        raw: '泛化工程改造',
        zh: '边界一次性校验 + 单一事实源 + 端到端真链路实证',
        en: 'boundary validation + single source of truth + live end-to-end verification',
      },
      landscape: {
        raw: '泛化空间诉求',
        zh: '1.6m 人视纵深序列 + 材质肌理边界 + 可落地高差排水',
        en: '1.6m eye-level sequence + material palette boundaries + buildable grading/drainage',
      },
      product: {
        raw: '开放需求构想',
        zh: '单核心 MVP 闭环 + 显式 Non-goals 清单 + 3 个高杠杆取舍问题',
        en: 'single-loop MVP + explicit non-goals + 3 high-leverage tradeoff questions',
      },
      writing: {
        raw: '泛化表达诉求',
        zh: '反常识首屏钩子 + 一手实证对比 + /no-prose 高密度短句',
        en: 'contrarian opening hook + primary-source contrast + /no-prose crisp cadence',
      },
    };
    found.push(defaultsByDomain[domainId] || defaultsByDomain.fullstack);
  }

  return found.slice(0, 4);
}

/** Route to the highest-leverage @poteto moves & principles */
export function selectMovesAndPrinciples(input, domainId, pinnedPrinciples = []) {
  const clean = normalizeInput(input);
  const lower = clean.toLowerCase();
  const domain = DOMAIN_BY_ID[domainId] || DOMAIN_BY_ID.fullstack;

  const moveScores = new Map(MOVES.map((m) => [m.id, 0]));
  const principleScores = new Map(PRINCIPLES.map((p) => [p.id, 0]));

  // Seed gently from domain defaults
  (domain.defaultMoves || []).forEach((id, idx) => {
    moveScores.set(id, (moveScores.get(id) || 0) + (2.2 - idx * 0.4));
  });
  (domain.defaultPrinciples || []).forEach((id, idx) => {
    principleScores.set(id, (principleScores.get(id) || 0) + (2.0 - idx * 0.35));
  });

  // High-signal trigger rules for the 6 moves
  const moveSignals = [
    {
      id: 'reframe',
      re: /高级|丝滑|好看|自然|松弛|网感|爆款|氛围|质感|ai\s*味|模板|专业一点|舒服/i,
      weight: 3.4,
    },
    {
      id: 'restate',
      re: /帮我|需求|方案|改一下|重构|复杂|边界|别影响|直接给甲方/i,
      weight: 2.0,
    },
    {
      id: 'empirical',
      re: /报错|超时|bug|修|测试|验证|上线|出图|交付|偶发|性能|卡顿/i,
      weight: 3.5,
    },
    {
      id: 'interview',
      re: /想做|规划|大而全|不知道|怎么选|方向|思路|从零|立项|策划/i,
      weight: 4.2,
    },
    {
      id: 'delusional',
      re: /越写越乱|小修小补|五六个文件|重做|重构|提速|复杂度|耦合|彻底|重构下/i,
      weight: 4.4,
    },
    {
      id: 'subtract',
      re: /兼容保留|先留着|老代码|旧接口|大而全|模板|废话|精简|太长|冗余|简洁/i,
      weight: 3.6,
    },
  ];

  for (const sig of moveSignals) {
    if (sig.re.test(clean)) {
      moveScores.set(sig.id, (moveScores.get(sig.id) || 0) + sig.weight);
    }
  }

  // Score all 16 principles by keyword & intent match
  for (const p of PRINCIPLES) {
    let score = principleScores.get(p.id) || 0;
    for (const kw of p.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        score += 1.9;
      }
    }
    principleScores.set(p.id, score);
  }

  // Extra surgical boosts for signature @poteto anti-patterns
  if (/重试|超时|偶发/.test(clean)) {
    principleScores.set('fix-root-causes', (principleScores.get('fix-root-causes') || 0) + 4.5);
    principleScores.set('make-operations-idempotent', (principleScores.get('make-operations-idempotent') || 0) + 2.5);
  }
  if (/兼容|保留|老接口|老代码|旧调用/.test(clean)) {
    principleScores.set('migrate-callers-then-delete-legacy-apis', (principleScores.get('migrate-callers-then-delete-legacy-apis') || 0) + 5.0);
  }
  if (/越写越乱|小修小补|五六个文件|多个文件/.test(clean)) {
    principleScores.set('redesign-from-first-principles', (principleScores.get('redesign-from-first-principles') || 0) + 4.8);
    principleScores.set('foundational-thinking', (principleScores.get('foundational-thinking') || 0) + 3.4);
    principleScores.set('serialize-shared-state-mutations', (principleScores.get('serialize-shared-state-mutations') || 0) + 3.0);
  }
  if (/大而全|规划/.test(clean)) {
    principleScores.set('subtract-before-you-add', (principleScores.get('subtract-before-you-add') || 0) + 4.0);
    principleScores.set('cost-aware-delegation', (principleScores.get('cost-aware-delegation') || 0) + 3.2);
    principleScores.set('exhaust-the-design-space', (principleScores.get('exhaust-the-design-space') || 0) + 3.0);
  }

  // Respect explicitly pinned principles from the 16-principle drawer
  const validPinned = (pinnedPrinciples || []).filter((id) => Boolean(PRINCIPLE_BY_ID[id]));
  for (const pid of validPinned) {
    principleScores.set(pid, (principleScores.get(pid) || 0) + 10);
    const p = PRINCIPLE_BY_ID[pid];
    if (p && MOVE_BY_ID[p.move]) {
      moveScores.set(p.move, (moveScores.get(p.move) || 0) + 2.5);
    }
  }

  const moves = [...moveScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id]) => MOVE_BY_ID[id]);

  // Always ensure empirical verification or reverse-interview closure is present
  const principles = [...principleScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(3, Math.min(5, 3 + validPinned.length)))
    .map(([id]) => PRINCIPLE_BY_ID[id]);

  const primaryMove = moves[0];
  const secondaryMove = moves[1];

  const intentDiagnosisZh = buildDiagnosisZh(clean, domain, moves, principles);
  const intentDiagnosisEn = buildDiagnosisEn(clean, domain, moves, principles, primaryMove, secondaryMove);

  return {
    moves,
    principles,
    intentDiagnosisZh,
    intentDiagnosisEn,
  };
}

function buildDiagnosisZh(clean, domain, moves, principles) {
  const flags = [];
  if (/高级|丝滑|好看|自然|松弛|爆款|网感|氛围/.test(clean)) {
    flags.push('包含主观模糊形容词，直接丢给 AI 易触发“泛化模板味”');
  }
  if (/加个重试|加重试|兜底/.test(clean)) {
    flags.push('倾向用表面重试掩盖根因，需切换为“查陈旧状态 + 治本验证”');
  }
  if (/兼容|保留|老接口|老代码/.test(clean)) {
    flags.push('暗藏“新旧并存双轨债”，应转为迁移调用方后彻底清理');
  }
  if (/大而全|规划|想做/.test(clean)) {
    flags.push('目标尚处发散态，先做 3 问反向采访与减法边界比直接出全案杠杆更高');
  }
  if (/越写越乱|小修小补/.test(clean)) {
    flags.push('正陷入局部打补丁陷阱，适合用极端目标触发第一性原理重设计');
  }
  if (flags.length === 0) {
    flags.push(`归类为「${domain.zh}」任务，缺少硬约束边界与实证验收标准`);
  }
  const moveNames = moves.map((m) => m.zh).join(' + ');
  return `${flags.join('；')}。已路由至「${moveNames}」，锚定 ${principles.length} 条 @poteto 原则。`;
}

function buildDiagnosisEn(clean, domain, moves, principles, primaryMove, secondaryMove) {
  const moveNames = [primaryMove?.en, secondaryMove?.en].filter(Boolean).join(' + ');
  return `Classified under ${domain.en}. Original phrasing leaves room for vague defaults or unverified claims; routed to ${moveNames} with ${principles.length} @poteto structural principles.`;
}

/** Build structured /no-prose Chinese prompt explicitly mapped 1:1 to matched M1–M6 moves */
function buildPromptZh({ clean, domain, moves, principles, anchors, proofList, depth }) {
  const anchorLines = anchors.map((a) => `- 「${a.raw}」→ ${a.zh}`).join('\n');
  const principleLines = principles
    .map((p) => `- [#${String(p.number).padStart(2, '0')} ${p.en}] ${p.promptAnchorZh}`)
    .join('\n');
  const proofLines = proofList
    .slice(0, depth === 'deep' ? 4 : 3)
    .map((item) => `- 防「${item.lie}」：${item.check}`)
    .join('\n');

  const sections = [`目标（/no-prose · ${domain.zh}）：${clean}`];
  const hasMove = (id) => moves.some((m) => m.id === id);

  for (const m of moves) {
    if (m.id === 'reframe') {
      sections.push(`[${m.code} ${m.zh} · Reframe]\n把原话里的模糊词落位为可执行专业锚点：\n${anchorLines}`);
    } else if (m.id === 'subtract') {
      sections.push(`[${m.code} ${m.zh} · Subtract /no-prose]\n先删再改，绝不叠床架屋：\n${principleLines}`);
    } else if (m.id === 'restate') {
      sections.push(
        `[${m.code} ${m.zh} · In Your Own Words]\nRestate in your own words what you think my goals are and what problem I'm trying to solve. Don't change any code yet.\n（动手前先用 ≤3 条复述目标、隐含前提与不改范围，等我确认后再改。）`
      );
    } else if (m.id === 'interview') {
      sections.push(
        `[${m.code} ${m.zh} · Reverse Interview]\nInterview me one high-leverage question at a time (with recommended defaults) before proposing a spec.\n（先别出大而全方案，每次只问 1 个最影响结果的关键问题，并列本期砍掉的 Non-goals。）`
      );
    } else if (m.id === 'delusional') {
      sections.push(
        `[${m.code} ${m.zh} · Delusional Goal]\n在不破坏核心功能前提下按第一性原理重设计：若要求复杂度砍半或关键链路提速 10x，给出 2 套底层方案对比，不要在旧补丁上小修小补。`
      );
    } else if (m.id === 'empirical') {
      sections.push(
        `[${m.code} ${m.zh} · Prove It Works]\nApply Prove It Works. Be empirical. 禁止拿编译通过或口头宣称交差：\n${proofLines}`
      );
    }
  }

  // Always guarantee an explicit [M3 实证验收] section even if M3 wasn't in top-3 moves
  if (!hasMove('empirical')) {
    sections.push(
      `[M3 实证验收 · Prove It Works]\nBe empirical. 禁止口头宣称“已完成”，必须附真实可观测证据：\n${proofLines}`
    );
  }
  if (!hasMove('subtract') && principles.length) {
    sections.push(`[关联 @poteto 工程原则]\n${principleLines}`);
  }

  if (depth === 'deep') {
    sections.push(
      '结构化输出要求：\n- 先列「先删掉什么（Subtract Before You Add）」，再做最小改动。\n- 存在 2 种以上解法时，先做可切换原型并附截图/实测数据让我拍板（不写死偏好细节）。'
    );
  }

  return sections.join('\n\n');
}

/** Build structured /no-prose English prompt explicitly mapped 1:1 to matched M1–M6 moves */
function buildPromptEn({ clean, domain, moves, principles, anchors, proofList, depth }) {
  const anchorLines = anchors.map((a) => `- "${a.raw}" -> ${a.en}`).join('\n');
  const principleLines = principles
    .map((p) => `- [#${String(p.number).padStart(2, '0')} ${p.en}] ${p.promptAnchorEn}`)
    .join('\n');
  const proofLines = proofList
    .slice(0, depth === 'deep' ? 4 : 3)
    .map((item) => `- Guard against "${item.lie}": ${item.check}`)
    .join('\n');

  const sections = [`Goal (/no-prose · ${domain.en}): ${clean}`];
  const hasMove = (id) => moves.some((m) => m.id === id);

  for (const m of moves) {
    if (m.id === 'reframe') {
      sections.push(`[${m.code} ${m.en}]\nReplace vague words with concrete domain anchors:\n${anchorLines}`);
    } else if (m.id === 'subtract') {
      sections.push(`[${m.code} ${m.en}]\nSubtract before adding; remove dead paths & slop first:\n${principleLines}`);
    } else if (m.id === 'restate') {
      sections.push(
        `[${m.code} ${m.en}]\nRestate in your own words what you think my goals are and what problem I'm trying to solve. Don't change any code yet.`
      );
    } else if (m.id === 'interview') {
      sections.push(
        `[${m.code} ${m.en}]\nInterview me one high-leverage question at a time (with recommended defaults) and list explicit V1 non-goals before drafting a plan.`
      );
    } else if (m.id === 'delusional') {
      sections.push(
        `[${m.code} ${m.en}]\nRedesign from first principles without breaking core behavior: how would you cut complexity in half or make the critical path 10x faster? Compare 2 foundational designs before coding.`
      );
    } else if (m.id === 'empirical') {
      sections.push(
        `[${m.code} ${m.en}]\nApply Prove It Works. Be empirical. Show real output, not build logs:\n${proofLines}`
      );
    }
  }

  if (!hasMove('empirical')) {
    sections.push(`[M3 Be Empirical]\nApply Prove It Works. Be empirical:\n${proofLines}`);
  }
  if (!hasMove('subtract') && principles.length) {
    sections.push(`[@poteto Principles]\n${principleLines}`);
  }

  if (depth === 'deep') {
    sections.push(
      'Output Contract:\n- State what to subtract/delete before adding anything new.\n- Prototype 2–3 competing options behind a switcher and send screenshots/numbers so I can pick from things that run.'
    );
  }

  return sections.join('\n\n');
}

/** Compute signal-to-noise and before/after comparison metrics */
export function computeMetrics(input, outputPrompt, anchorsCount, principlesCount) {
  const inputChars = input.length;
  const outputChars = outputPrompt.length;
  const constraintsCount = anchorsCount + principlesCount + 3;
  const vagueHits = (input.match(/高级|丝滑|好看|自然|松弛|爆款|网感|大而全|小修小补|加个重试|兼容保留|一下|一点/g) || []).length;
  const signalScoreBefore = Math.max(18, Math.min(62, 54 - vagueHits * 11 + (inputChars > 80 ? 4 : 0)));
  const signalScoreAfter = Math.min(98, 78 + anchorsCount * 4 + principlesCount * 2);

  return {
    inputChars,
    outputChars,
    vagueHits,
    constraintsCount,
    signalScoreBefore,
    signalScoreAfter,
    signalDelta: signalScoreAfter - signalScoreBefore,
    ratioText: `${inputChars}字 → ${outputChars}字`,
    signalText: `${signalScoreBefore}% → ${signalScoreAfter}%`,
  };
}

/**
 * (A) Offline High-Precision Routing Translation Engine
 */
export function translateOffline(rawInput, options = {}) {
  const clean = normalizeInput(rawInput);
  if (!clean) {
    return {
      ok: false,
      code: 'EMPTY_INPUT',
      error: '请输入一句大白话需求，或点击下方样例快速体验。',
    };
  }

  const truncated = clean.length > MAX_INPUT_CHARS;
  const boundedInput = truncated ? clean.slice(0, MAX_INPUT_CHARS) : clean;
  const lang = options.lang === 'en' ? 'en' : 'zh';
  const depth = options.depth === 'deep' ? 'deep' : 'concise';
  const preferredDomain = options.domain || 'auto';
  const pinnedPrinciples = Array.isArray(options.pinnedPrinciples) ? options.pinnedPrinciples : [];

  const domainMatch = detectDomain(boundedInput, preferredDomain);
  const domain = DOMAIN_BY_ID[domainMatch.id] || DOMAIN_BY_ID.fullstack;
  const anchors = matchVagueTerms(boundedInput, domain.id);
  const { moves, principles, intentDiagnosisZh, intentDiagnosisEn } = selectMovesAndPrinciples(
    boundedInput,
    domain.id,
    pinnedPrinciples
  );

  const proofZh = domain.whatUsuallyLiesZh || DOMAIN_BY_ID.fullstack.whatUsuallyLiesZh;
  const proofEn = domain.whatUsuallyLiesEn || DOMAIN_BY_ID.fullstack.whatUsuallyLiesEn;

  const promptZh = buildPromptZh({
    clean: boundedInput,
    domain,
    moves,
    principles,
    anchors,
    proofList: proofZh,
    depth,
  });

  const promptEn = buildPromptEn({
    clean: boundedInput,
    domain,
    moves,
    principles,
    anchors,
    proofList: proofEn,
    depth,
  });

  const activePrompt = lang === 'en' ? promptEn : promptZh;
  const metrics = computeMetrics(boundedInput, activePrompt, anchors.length, principles.length);

  return {
    ok: true,
    mode: 'offline',
    truncated,
    input: boundedInput,
    lang,
    depth,
    domain: {
      id: domain.id,
      zh: domain.zh,
      en: domain.en,
      confidence: domainMatch.confidence,
      locked: domainMatch.locked,
      matchedKeywords: domainMatch.matchedKeywords,
    },
    diagnosis: {
      zh: intentDiagnosisZh,
      en: intentDiagnosisEn,
    },
    moves,
    principles,
    termAnchors: anchors,
    prompts: {
      zh: promptZh,
      en: promptEn,
    },
    activePrompt,
    verification: {
      zh: proofZh,
      en: proofEn,
    },
    metrics,
  };
}

/**
 * (B) Local Agent CLI Bridge Translation (Zero API Key!)
 * Calls local server.mjs POST /api/translate -> authenticated agy / claude / codex CLI.
 * Gracefully falls back to translateOffline() when running on static hosting or if unavailable.
 */
export async function translateWithLocalAgent(rawInput, options = {}, { signal, endpoint = '/api/translate' } = {}) {
  const baseline = translateOffline(rawInput, options);
  if (!baseline.ok) return baseline;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        input: baseline.input,
        domain: baseline.domain.zh,
        depth: baseline.depth,
        lang: baseline.lang,
        pinnedPrinciples: options.pinnedPrinciples || [],
        routedMoves: baseline.moves.map((m) => `${m.code} ${m.zh} (${m.en})`),
        routedPrinciples: baseline.principles.map((p) => `#${String(p.number).padStart(2, '0')} ${p.en} (${p.zh})`),
      }),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok || !json.data) {
      throw new Error(json?.error || `HTTP ${res.status}`);
    }

    const parsed = json.data;
    const promptZh = String(parsed.promptZh || baseline.prompts.zh).trim();
    const promptEn = String(parsed.promptEn || baseline.prompts.en).trim();
    const activePrompt = baseline.lang === 'en' ? promptEn : promptZh;

    const anchors = Array.isArray(parsed.anchors) && parsed.anchors.length > 0
      ? parsed.anchors.slice(0, 4).map((a) => ({
          raw: String(a.raw || '模糊表述'),
          zh: String(a.zh || ''),
          en: String(a.en || a.zh || ''),
        }))
      : baseline.termAnchors;

    const verificationZh = Array.isArray(parsed.verificationZh) && parsed.verificationZh.length > 0
      ? parsed.verificationZh.slice(0, 4).map((v) => ({
          lie: String(v.lie || '隐性风险'),
          check: String(v.check || ''),
        }))
      : baseline.verification.zh;

    const verificationEn = Array.isArray(parsed.verificationEn) && parsed.verificationEn.length > 0
      ? parsed.verificationEn.slice(0, 4).map((v) => ({
          lie: String(v.lie || 'Risk'),
          check: String(v.check || ''),
        }))
      : baseline.verification.en;

    const metrics = computeMetrics(
      baseline.input,
      activePrompt,
      anchors.length,
      baseline.principles.length
    );

    return {
      ...baseline,
      mode: 'local-agent',
      agentName: json.agent?.name || '本机 Agent',
      agentId: json.agent?.id || 'local',
      elapsedMs: Number(json.elapsedMs) || 0,
      diagnosis: {
        zh: String(parsed.diagnosisZh || baseline.diagnosis.zh),
        en: String(parsed.diagnosisEn || baseline.diagnosis.en),
      },
      termAnchors: anchors,
      prompts: { zh: promptZh, en: promptEn },
      activePrompt,
      verification: { zh: verificationZh, en: verificationEn },
      metrics,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true, error: '已取消本次翻译' };
    }
    return {
      ...baseline,
      mode: 'offline-fallback',
      fallbackReason: `本机 Agent 暂未响应（${err?.message || '纯静态模式'}），已使用内置规则引擎完成兜底翻译。`,
    };
  }
}

function extractJsonObject(text) {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Search the 16 @poteto principles by query and optional move filter */
export function searchPrinciples(query = '', moveFilter = 'all') {
  const q = normalizeInput(query).toLowerCase();
  return PRINCIPLES.filter((p) => {
    if (moveFilter && moveFilter !== 'all' && p.move !== moveFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      p.id,
      String(p.number),
      p.en,
      p.zh,
      p.summaryZh,
      p.summaryEn,
      p.antiPatternZh,
      ...(p.keywords || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

/**
 * (C) Live SSE Streaming Translation via Warm Persistent Local Agent
 * Streams token deltas live into the top-right result box (~4-6s warm, ~1ms cached)!
 */
export async function streamLocalAgentTranslation(
  rawInput,
  options = {},
  { signal, endpoint = '/api/translate-stream', onDelta } = {}
) {
  const baseline = translateOffline(rawInput, options);
  if (!baseline.ok) return baseline;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        input: baseline.input,
        domain: baseline.domain.zh,
        depth: baseline.depth,
        lang: baseline.lang,
        presetHint: options.presetHint || '',
        pinnedPrinciples: options.pinnedPrinciples || [],
        routedMoves: baseline.moves.map((m) => `${m.code} ${m.zh} (${m.en})`),
        routedPrinciples: baseline.principles.map((p) => `#${String(p.number).padStart(2, '0')} ${p.en} (${p.zh})`),
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let streamedText = '';
    let donePayload = null;
    let streamError = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        const lines = chunk.split('\n');
        let evName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        let parsed;
        try { parsed = JSON.parse(dataLine); } catch { continue; }

        if (evName === 'delta' && typeof parsed.text === 'string') {
          streamedText += parsed.text;
          onDelta?.(streamedText);
        } else if (evName === 'done') {
          donePayload = parsed;
        } else if (evName === 'error') {
          streamError = parsed.error || '本机 Agent 翻译失败';
        }
      }
    }

    if (streamError) throw new Error(streamError);

    const finalText = String(donePayload?.prompt || streamedText || '').trim();
    if (!finalText) throw new Error('本机 Agent 返回为空');

    const prompts = { ...baseline.prompts };
    if (baseline.lang === 'en') prompts.en = finalText;
    else prompts.zh = finalText;

    const metrics = computeMetrics(
      baseline.input,
      finalText,
      baseline.termAnchors.length,
      baseline.principles.length
    );

    return {
      ...baseline,
      mode: 'local-agent',
      cached: Boolean(donePayload?.cached),
      agentName: donePayload?.agent?.name || '本机 Agent',
      agentId: donePayload?.agent?.id || 'agy',
      elapsedMs: Number(donePayload?.elapsedMs) || 0,
      prompts,
      activePrompt: finalText,
      metrics,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true, error: '已停止本机 AI 精修，保留当前可用结果' };
    }
    return {
      ...baseline,
      mode: 'offline-fallback',
      fallbackReason: '',
    };
  }
}

export { MOVES, PRINCIPLES, DOMAINS };
