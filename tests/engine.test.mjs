import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  PRINCIPLES,
  MOVES,
  EXAMPLES,
  QUICK_PRESETS,
  POTETO_META,
} from '../src/poteto-kb.js';
import {
  detectDomain,
  translateOffline,
  translateWithLocalAgent,
  streamLocalAgentTranslation,
  searchPrinciples,
} from '../src/translator-engine.js';
import { createStaticServer } from '../server.mjs';
import { wrapTextLines, buildShareCardCopy } from '../src/share-card.js';

test('knowledge base contains exact 6 moves, 16 official @poteto principles, and 10 viral quick presets', () => {
  assert.equal(MOVES.length, 6);
  assert.equal(PRINCIPLES.length, 16);
  assert.equal(EXAMPLES.length, 6);
  assert.equal(QUICK_PRESETS.length, 10);
  assert.ok(QUICK_PRESETS.every((q) => q.promptZh.length > 20 && q.promptEn.length > 20));
  assert.ok(POTETO_META.repos.includes('poteto/brainmaxxing'));

  const expectedSlugs = [
    'boundary-discipline',
    'cost-aware-delegation',
    'encode-lessons-in-structure',
    'exhaust-the-design-space',
    'experience-first',
    'fix-root-causes',
    'foundational-thinking',
    'guard-the-context-window',
    'make-operations-idempotent',
    'migrate-callers-then-delete-legacy-apis',
    'never-block-on-the-human',
    'outcome-oriented-execution',
    'prove-it-works',
    'redesign-from-first-principles',
    'serialize-shared-state-mutations',
    'subtract-before-you-add',
  ];
  assert.deepEqual(
    PRINCIPLES.map((p) => p.id),
    expectedSlugs
  );
});

test('offline routing accurately classifies all 5 core domains', () => {
  const cases = [
    {
      input: '帮我把这个页面改得高级一点、丝滑一点，别像 AI 写的模板',
      expected: 'frontend',
      mustIncludePrinciple: 'experience-first',
    },
    {
      input: '这个同步接口偶尔会超时报错，帮我先加个重试修一下，老代码兼容保留着',
      expected: 'fullstack',
      mustIncludePrinciple: 'fix-root-causes',
    },
    {
      input: '帮我把这个住宅中庭景观方案改得更自然松弛一点，氛围高级，出图给甲方看',
      expected: 'landscape',
      mustIncludePrinciple: 'experience-first',
    },
    {
      input: '我想做一个给团队用的 AI 知识库产品功能，先帮我规划大而全方案',
      expected: 'product',
      mustIncludePrinciple: 'subtract-before-you-add',
    },
    {
      input: '帮我把这段技术解读改得更有网感、像小红书爆款文章，别太枯燥',
      expected: 'writing',
      mustIncludePrinciple: 'guard-the-context-window',
    },
  ];

  for (const c of cases) {
    const detected = detectDomain(c.input, 'auto');
    assert.equal(detected.id, c.expected, `Expected domain ${c.expected} for: ${c.input}`);

    const res = translateOffline(c.input, { domain: 'auto', lang: 'zh', depth: 'concise' });
    assert.equal(res.ok, true);
    assert.equal(res.domain.id, c.expected);
    assert.ok(res.termAnchors.length >= 1);
    assert.ok(
      res.principles.some((p) => p.id === c.mustIncludePrinciple),
      `Expected principle ${c.mustIncludePrinciple} in ${res.principles.map((p) => p.id).join(', ')}`
    );
    assert.ok(res.prompts.zh.includes('/no-prose'));
    assert.ok(res.prompts.en.includes('/no-prose'));
    assert.ok(res.verification.zh.length >= 3);
    assert.ok(res.verification.en.length >= 3);
  }
});

test('fullstack legacy & root-cause anti-patterns trigger exact surgical principles', () => {
  const res = translateOffline('接口偶尔超时，加个重试，顺便把老接口兼容保留着', {
    lang: 'en',
    depth: 'deep',
  });
  assert.equal(res.ok, true);
  const ids = res.principles.map((p) => p.id);
  assert.ok(ids.includes('fix-root-causes'));
  assert.ok(ids.includes('migrate-callers-then-delete-legacy-apis'));
  assert.equal(res.activePrompt, res.prompts.en);
  assert.ok(res.prompts.en.includes('Output Contract:'));
  assert.ok(res.prompts.zh.includes('结构化输出要求：'));
});

test('empty, whitespace, non-string, and extreme-length inputs are handled safely at boundary', () => {
  for (const bad of ['', '   \n\t  ', null, undefined, 123]) {
    const res = translateOffline(bad);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EMPTY_INPUT');
  }

  const huge = '重构状态管理模块并消除并发竞态 '.repeat(500);
  const clamped = translateOffline(huge, { domain: 'fullstack' });
  assert.equal(clamped.ok, true);
  assert.equal(clamped.truncated, true);
  assert.equal(clamped.input.length, 4000);
});

test('16-principle search supports slug, Chinese keywords, English title, and move filter', () => {
  assert.equal(searchPrinciples('', 'all').length, 16);

  const bySlug = searchPrinciples('legacy');
  assert.equal(bySlug.length, 1);
  assert.equal(bySlug[0].id, 'migrate-callers-then-delete-legacy-apis');

  const byZh = searchPrinciples('幂等');
  assert.equal(byZh.length, 1);
  assert.equal(byZh[0].id, 'make-operations-idempotent');

  const byMove = searchPrinciples('', 'subtract');
  assert.ok(byMove.length >= 4);
  assert.ok(byMove.every((p) => p.move === 'subtract'));
});

test('local agent bridge handles /api/agent-status and /api/translate cleanly without any API key', async () => {
  const mockAgent = { id: 'agy', name: 'Antigravity (agy)', bin: '/mock/agy' };
  const server = createStaticServer(undefined, {
    agentDetector: () => [mockAgent],
    agentRunner: async () => ({
      diagnosisZh: '把“高级一点”替换为具体液态玻璃与阻尼动效参数。',
      diagnosisEn: 'Replace vague polish requests with concrete glass and damped motion specs.',
      promptZh: '目标：删除廉价渐变与粗阴影，按 Apple Liquid Glass 重构 UI。验收：2x 截图 + 0 console error。',
      promptEn: 'Goal: strip generic gradients, apply concentric glass & damped springs. Proof: 2x screenshots + 0 errors.',
      anchors: [{ raw: '高级一点', zh: '同心圆角 + 薄晶液态玻璃', en: 'Concentric radii + thin liquid glass' }],
      verificationZh: [{ lie: '口头宣称变高级', check: '检查 2x Retina 实拍截图与 0 控制台报错' }],
      verificationEn: [{ lie: 'Claims cleaner UI', check: 'Inspect 2x screenshots and zero console errors' }],
    }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const statusRes = await fetch(`http://127.0.0.1:${port}/api/agent-status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.available, true);
    assert.equal(statusJson.activeAgent.id, 'agy');

    const tr = await translateWithLocalAgent(
      '把页面改高级一点',
      { lang: 'zh' },
      { endpoint: `http://127.0.0.1:${port}/api/translate` }
    );
    assert.equal(tr.ok, true);
    assert.equal(tr.mode, 'local-agent');
    assert.equal(tr.agentId, 'agy');
    assert.ok(tr.prompts.zh.includes('Apple Liquid Glass'));
    assert.ok(tr.prompts.en.includes('Concentric') || tr.prompts.en.includes('concentric'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('SSE streaming endpoint streams deltas and serves repeated calls from 1ms LRU cache', async () => {
  let calls = 0;
  const mockAgent = { id: 'agy', name: 'Antigravity (gemini-helium-low)', bin: '/mock/agy' };
  const server = createStaticServer(undefined, {
    agentDetector: () => [mockAgent],
    agentRunner: async () => {
      calls++;
      return '1. 目标与减法：删除多余装饰与弹跳动画。\n2. 专业锚点：仅动 transform/opacity。\n3. 实证验收：附 2x 截图与 0 报错日志。';
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const deltas = [];
    const r1 = await streamLocalAgentTranslation(
      '把这个按钮改高级一点',
      { lang: 'zh', depth: 'concise' },
      { endpoint: `http://127.0.0.1:${port}/api/translate-stream`, onDelta: (t) => deltas.push(t) }
    );
    assert.equal(r1.ok, true);
    assert.equal(r1.mode, 'local-agent');
    assert.equal(r1.cached, false);
    assert.ok(deltas.length >= 1);
    assert.equal(calls, 1);

    const r2 = await streamLocalAgentTranslation(
      '把这个按钮改高级一点',
      { lang: 'zh', depth: 'concise' },
      { endpoint: `http://127.0.0.1:${port}/api/translate-stream` }
    );
    assert.equal(r2.ok, true);
    assert.equal(r2.cached, true);
    assert.equal(calls, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local agent translator gracefully falls back to offline rules when endpoint is unreachable', async () => {
  const res = await translateWithLocalAgent(
    '把页面改高级一点',
    { lang: 'zh' },
    { endpoint: 'http://127.0.0.1:1/api/translate' }
  );
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'offline-fallback');
  assert.ok(res.prompts.zh.length > 40);
});

test('static preview server serves index, CSS, JS with HTTP 200 and blocks path traversal', async () => {
  const server = createStaticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const request = (urlPath) =>
    new Promise((resolve, reject) => {
      http
        .get(`http://127.0.0.1:${port}${urlPath}`, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        })
        .on('error', reject);
    });

  try {
    const home = await request('/');
    assert.equal(home.status, 200);
    assert.ok(home.headers['content-type'].includes('text/html'));
    assert.ok(home.body.includes('Poteto Translator'));

    const css = await request('/styles/app.css');
    assert.equal(css.status, 200);
    assert.ok(css.headers['content-type'].includes('text/css'));

    const js = await request('/src/app.js');
    assert.equal(js.status, 200);
    assert.ok(js.headers['content-type'].includes('text/javascript'));

    const missing = await request('/does-not-exist.xyz');
    assert.equal(missing.status, 404);

    const traversal = await request('/..%2f..%2fetc%2fpasswd');
    assert.ok(traversal.status === 403 || traversal.status === 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('share-card wrapTextLines preserves English words, prevents Chinese orphan punctuation, and localizes English card cleanly', () => {
  // Mock deterministic canvas measureText (CJK=12px, ASCII=7px)
  const mockCtx = {
    measureText(str) {
      let width = 0;
      for (const ch of String(str)) {
        width += ch.charCodeAt(0) > 127 ? 12 : 7;
      }
      return { width };
    },
  };

  // 1. English word wrapping must not split words mid-word and must not add ellipsis when all lines fit
  const enLines = wrapTextLines(
    mockCtx,
    'Refactor authentication middleware and validate boundaries cleanly.',
    145,
    6
  );
  assert.ok(enLines.length >= 3);
  assert.equal(enLines.join(' '), 'Refactor authentication middleware and validate boundaries cleanly.');
  assert.ok(!enLines[enLines.length - 1].endsWith('…'));
  for (const line of enLines) {
    assert.ok(mockCtx.measureText(line).width <= 145, `Line exceeded width: ${line}`);
  }

  // 2. Chinese leading-punctuation ban (避头) & opening-bracket trailing ban (避尾)
  const zhText = '帮我把这个页面改得高级一点、丝滑一点，别像模板（特别是弹窗），最后要真实截图。';
  const zhLines = wrapTextLines(mockCtx, zhText, 122, 6);
  const bannedStart = /^[,.;:!?)\]}%，。；：、！？）】》」』”’…·]/;
  for (const line of zhLines) {
    assert.ok(!bannedStart.test(line), `Orphan leading punctuation found in line: "${line}"`);
    assert.ok(!/[（【《「『(]$/.test(line), `Orphan trailing opening bracket found in line: "${line}"`);
  }

  // 2b. Truncated English line must not split an ASCII word or leave dangling ".…"
  const truncLines = wrapTextLines(
    mockCtx,
    'Run the real end-to-end verification pipeline and confirm zero regressions.',
    145,
    2
  );
  assert.equal(truncLines.length, 2);
  assert.ok(truncLines[1].endsWith('…'));
  assert.ok(!truncLines[1].includes('.…'));
  assert.ok(!/\bend-to-en…$/.test(truncLines[1]));

  // 3. English share-card copy contains zero CJK characters and uses typographic arrow
  const res = translateOffline('接口偶尔超时，加个重试，顺便把老接口兼容保留着', {
    lang: 'en',
    depth: 'concise',
  });
  const enCopy = buildShareCardCopy(res, { ratio: '16:9', lang: 'en' });
  const cjkRe = /[\u4e00-\u9fff]/;
  assert.equal(enCopy.title, 'Plain Request → Engineer Spec');
  assert.equal(enCopy.beforeLabel, 'BEFORE · PLAIN REQUEST');
  assert.equal(enCopy.diagnosisLabel, 'DIAGNOSIS · ROUTING');
  assert.ok(enCopy.signalBadge.startsWith('Signal '));
  assert.equal(enCopy.footerRight, 'Engineering · 16:9');
  for (const field of [
    enCopy.masthead,
    enCopy.signalBadge,
    enCopy.title,
    enCopy.beforeLabel,
    enCopy.diagnosisLabel,
    enCopy.afterLabel,
    enCopy.footerLeft,
    enCopy.footerRight,
    ...enCopy.moves,
    ...enCopy.principles,
  ]) {
    assert.ok(!cjkRe.test(field), `Unexpected CJK character in English share card field: ${field}`);
  }
});
