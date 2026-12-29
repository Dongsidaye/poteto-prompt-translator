/**
 * Poteto Prompt Translator — Interactive Controller (Zero-Dep Native ES Module)
 * - Real-time offline routing + optional OpenAI-compatible LLM deep mode
 * - Spring glider segmented controls, pointer pull, card edge sheen, click water ripples
 * - 16 @poteto principles searchable drawer + pin-to-prompt injection
 * - 2x Retina PNG comparison card export (3:4 & 16:9)
 */

import { DOMAINS, EXAMPLES, MOVES, PRINCIPLES, PRINCIPLE_BY_ID } from './poteto-kb.js';
import { searchPrinciples, translateOffline, translateWithLLM } from './translator-engine.js';
import { createPotetoOrb } from './orb-webgl.js';
import { downloadShareCard, renderShareCard } from './share-card.js';

const STORAGE_KEYS = Object.freeze({
  THEME: 'poteto_ui_mode_v1',
  LLM: 'poteto_llm_cfg_v1',
});

const LLM_PRESETS = Object.freeze({
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  qwen: {
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  ollama: {
    label: 'Ollama 本地',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:14b',
  },
});

const state = {
  theme: 'light',
  lang: 'zh',
  depth: 'concise',
  engine: 'offline', // 'offline' | 'llm'
  domain: 'auto',
  pinnedPrinciples: [],
  drawerMoveFilter: 'all',
  drawerQuery: '',
  highlightedPrincipleId: null,
  shareRatio: '3:4',
  checkedProofs: new Set(),
  lastResult: null,
  lastShareCard: null,
  llmConfig: loadLlmConfig(),
  translating: false,
};

let orb = null;
let toastTimer = 0;

/* ---------- Helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function loadLlmConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LLM);
    if (!raw) return { baseUrl: '', model: '', apiKey: '' };
    const parsed = JSON.parse(raw);
    return {
      baseUrl: String(parsed.baseUrl || ''),
      model: String(parsed.model || ''),
      apiKey: String(parsed.apiKey || ''),
    };
  } catch {
    return { baseUrl: '', model: '', apiKey: '' };
  }
}

function saveLlmConfig(cfg) {
  state.llmConfig = {
    baseUrl: String(cfg.baseUrl || '').trim(),
    model: String(cfg.model || '').trim(),
    apiKey: String(cfg.apiKey || '').trim(),
  };
  try {
    localStorage.setItem(STORAGE_KEYS.LLM, JSON.stringify(state.llmConfig));
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}

function hasValidLlmConfig() {
  const { baseUrl, model, apiKey } = state.llmConfig;
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);
  return Boolean(baseUrl && model && (apiKey || isLocal));
}

function showToast(msg) {
  const el = $('#toast-pill');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2200);
}

/* ---------- Spring Pointer Pull & Click Water Ripple ---------- */
function stepSpring(s, target, omega, zeta, dt) {
  const h = Math.min(Math.max(dt, 0), 0.05);
  const dx = s.x - target;
  if (Math.abs(dx) < 1e-4 && Math.abs(s.v) < 1e-4) {
    s.x = target;
    s.v = 0;
    return false;
  }
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const e = Math.exp(-zeta * omega * h);
  const c = Math.cos(wd * h);
  const sn = Math.sin(wd * h);
  const a = dx;
  const b = (s.v + zeta * omega * dx) / wd;
  s.x = target + e * (a * c + b * sn);
  s.v = e * ((b * wd - a * zeta * omega) * c - (a * wd + b * zeta * omega) * sn);
  return Math.abs(s.x - target) >= 1e-4 || Math.abs(s.v) >= 1e-4;
}

function bindPointerPull(selector, maxPull = 3.0) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;

  $$(selector).forEach((el) => {
    if (el.dataset.pullBound === '1') return;
    el.dataset.pullBound = '1';
    const sx = { x: 0, v: 0 };
    const sy = { x: 0, v: 0 };
    let tx = 0;
    let ty = 0;
    let rafId = 0;
    let lastTs = 0;

    const tick = (ts) => {
      const dt = lastTs ? (ts - lastTs) / 1000 : 1 / 60;
      lastTs = ts;
      const a = stepSpring(sx, tx, 17, 0.42, dt);
      const b = stepSpring(sy, ty, 12, 0.34, dt);
      if (Math.abs(sx.x) < 0.02 && Math.abs(sy.x) < 0.02) {
        el.style.transform = '';
        el.classList.remove('is-pulling');
      } else {
        el.classList.add('is-pulling');
        el.style.transform = `translate3d(${sx.x.toFixed(2)}px, ${sy.x.toFixed(2)}px, 0)`;
      }
      if (a || b) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
        lastTs = 0;
      }
    };
    const wake = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      tx = Math.max(-maxPull, Math.min(maxPull, (((e.clientX - r.left) / r.width - 0.5) * 2) * maxPull));
      ty = Math.max(-maxPull, Math.min(maxPull, (((e.clientY - r.top) / r.height - 0.5) * 2) * maxPull));
      wake();
    });
    const reset = () => {
      tx = 0;
      ty = 0;
      wake();
    };
    el.addEventListener('pointerleave', reset);
    el.addEventListener('pointercancel', reset);
  });
}

function bindCardSheen() {
  $$('.glass-card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(1)}px`);
      card.style.setProperty('--my', `${(e.clientY - r.top).toFixed(1)}px`);
    });
  });
}

function spawnRipple(e) {
  const btn = e.target.closest('.ui-btn, .capsule-btn, .example-chip, .modal-btn, .principle-badge');
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 0.85;
  const wave = document.createElement('span');
  wave.className = 'ripple-wave';
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${e.clientX - r.left - size / 2}px`;
  wave.style.top = `${e.clientY - r.top - size / 2}px`;
  btn.appendChild(wave);
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
}

/* ---------- Shared Spring Glider Positioning ---------- */
function syncGlider(container) {
  if (!container) return;
  const glider = $('.seg-glider', container);
  const active = $('.is-active', container);
  if (!glider || !active) return;
  const left = active.offsetLeft;
  const width = active.offsetWidth;
  glider.style.width = `${width}px`;
  glider.style.transform = `translate3d(${left}px, 0, 0)`;
}

function syncAllGliders() {
  $$('[data-glider-group]').forEach(syncGlider);
}

/* ---------- Theme ---------- */
function applyTheme(mode, persist = true) {
  state.theme = mode === 'dark' ? 'dark' : 'light';
  document.body.dataset.uiMode = state.theme;
  const btn = $('#btn-theme');
  if (btn) {
    btn.setAttribute('aria-pressed', state.theme === 'dark' ? 'true' : 'false');
    btn.title = state.theme === 'dark' ? '切换暖白日间模式' : '切换曜石黑夜模式';
    const label = $('.theme-label', btn);
    if (label) label.textContent = state.theme === 'dark' ? '日间' : '夜色';
  }
  if (orb) orb.setDark(state.theme === 'dark');
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, state.theme);
    } catch {
      // ignore
    }
  }
  if ($('#share-modal')?.classList.contains('is-open')) {
    refreshSharePreview();
  }
}

/* ---------- Render Domain Bar & Examples ---------- */
function renderDomainBar() {
  const bar = $('#domain-bar');
  if (!bar) return;
  bar.innerHTML = `<span class="seg-glider" aria-hidden="true"></span>${DOMAINS.map(
    (d) => `
      <button
        type="button"
        class="domain-btn ${state.domain === d.id ? 'is-active' : ''}"
        data-domain="${d.id}"
        role="radio"
        aria-checked="${state.domain === d.id ? 'true' : 'false'}"
      >${d.shortZh}</button>`
  ).join('')}`;
  requestAnimationFrame(() => syncGlider(bar));
}

function renderExamples() {
  const grid = $('#examples-grid');
  if (!grid) return;
  grid.innerHTML = EXAMPLES.map(
    (ex) => `
      <button type="button" class="example-chip" data-example-id="${ex.id}">
        <span class="example-chip-top">
          <span class="example-chip-domain">${ex.titleZh}</span>
          <span class="example-chip-move">${ex.moveHint}</span>
        </span>
        <span class="example-chip-text">${escapeHtml(ex.input)}</span>
      </button>`
  ).join('');
}

function renderPinnedBar() {
  const bar = $('#pinned-bar');
  if (!bar) return;
  if (state.pinnedPrinciples.length === 0) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;
  bar.innerHTML = `
    <span class="pinned-label">已注入原则</span>
    ${state.pinnedPrinciples
      .map((id) => {
        const p = PRINCIPLE_BY_ID[id];
        if (!p) return '';
        return `
          <span class="pinned-tag">
            <span>${escapeHtml(p.en)}</span>
            <button type="button" class="pinned-remove" data-unpin="${p.id}" aria-label="移除 ${escapeHtml(p.en)}">×</button>
          </span>`;
      })
      .join('')}
  `;
}

/* ---------- Core Translation Flow ---------- */
async function runTranslation({ focusOrb = true } = {}) {
  const textarea = $('#prompt-input');
  const raw = textarea ? textarea.value : '';
  const charEl = $('#char-count');
  if (charEl) charEl.textContent = `${raw.trim().length} 字`;

  if (!raw.trim()) {
    showToast('先输入一句大白话，或点选下方样例');
    return;
  }

  state.translating = true;
  const translateBtn = $('#btn-translate');
  if (translateBtn) translateBtn.disabled = true;
  if (orb && focusOrb) orb.setMode('thinking');

  const opts = {
    domain: state.domain,
    lang: state.lang,
    depth: state.depth,
    pinnedPrinciples: state.pinnedPrinciples,
  };

  let result;
  if (state.engine === 'llm') {
    result = await translateWithLLM(raw, opts, state.llmConfig);
  } else {
    result = translateOffline(raw, opts);
  }

  state.translating = false;
  if (translateBtn) translateBtn.disabled = false;
  if (orb) {
    orb.setMode('idle');
    orb.pulse(850);
  }

  if (!result.ok) {
    showToast(result.error || '翻译失败');
    return;
  }

  state.lastResult = result;
  state.checkedProofs.clear();
  renderResult(result);
}

function renderResult(result) {
  if (!result) return;
  const isEn = state.lang === 'en';
  const activePrompt = isEn ? result.prompts.en : result.prompts.zh;
  result.activePrompt = activePrompt;

  // Metrics Hairline
  const mDomain = $('#metric-domain');
  const mRatio = $('#metric-ratio');
  const mSignal = $('#metric-signal');
  const mMode = $('#metric-mode');

  if (mDomain) {
    if (isEn) {
      const suffix = result.domain.locked ? ' · Locked' : ' · Auto';
      mDomain.textContent = `${result.domain.en || 'Engineering'}${suffix}`;
    } else {
      const suffix = result.domain.locked ? ' · 锁定' : ' · 识别';
      mDomain.textContent = `${result.domain.zh}${suffix}`;
    }
  }
  if (mRatio) {
    mRatio.textContent = `${result.input.length} → ${activePrompt.length}`;
  }
  if (mSignal) {
    mSignal.textContent = result.metrics.signalText;
  }
  if (mMode) {
    if (isEn) {
      mMode.textContent =
        result.mode === 'llm'
          ? `LLM · ${result.llmModel || 'API'}`
          : result.mode === 'offline-fallback'
            ? 'Offline Fallback'
            : 'Offline';
    } else {
      mMode.textContent =
        result.mode === 'llm'
          ? `LLM · ${result.llmModel || 'API'}`
          : result.mode === 'offline-fallback'
            ? '离线降级'
            : '离线高精';
    }
  }

  // Diagnosis line
  const diagEl = $('#diagnosis-line');
  if (diagEl) {
    diagEl.textContent = isEn ? result.diagnosis.en : result.diagnosis.zh;
  }

  // Fallback / Engine Banner
  const banner = $('#engine-banner');
  if (banner) {
    if (result.fallbackReason) {
      banner.hidden = false;
      banner.textContent = result.fallbackReason;
    } else if (result.truncated) {
      banner.hidden = false;
      banner.textContent = '输入超过 4000 字上限，已按核心前 4000 字边界截断处理。';
    } else {
      banner.hidden = true;
      banner.textContent = '';
    }
  }

  // Matched Moves + Principles Capsules
  const capsuleEl = $('#matched-capsules');
  if (capsuleEl) {
    const moveHtml = result.moves
      .map(
        (m) => `
          <span class="move-badge" title="${escapeHtml(m.taglineZh)}">
            <span class="badge-code">${m.code}</span>
            <span>${escapeHtml(isEn ? m.en : m.zh)}</span>
          </span>`
      )
      .join('');
    const principleHtml = result.principles
      .map(
        (p) => `
          <button
            type="button"
            class="principle-badge"
            data-open-principle="${p.id}"
            title="点击查看 @poteto 原则详情：${escapeHtml(p.zh)}"
          >
            <span class="badge-code">#${String(p.number).padStart(2, '0')}</span>
            <span>${escapeHtml(p.en)}</span>
          </button>`
      )
      .join('');
    capsuleEl.innerHTML = moveHtml + principleHtml;
  }

  // Term Anchor Replacements
  const anchorEl = $('#anchor-row');
  if (anchorEl) {
    anchorEl.innerHTML = result.termAnchors
      .map(
        (a) => `
          <span class="anchor-chip">
            <span class="anchor-raw">${escapeHtml(a.raw)}</span>
            <span class="anchor-arrow">→</span>
            <span class="anchor-pro">${escapeHtml(isEn ? a.en : a.zh)}</span>
          </span>`
      )
      .join('');
  }

  // Prompt Text
  const outEl = $('#prompt-output');
  if (outEl) {
    outEl.textContent = activePrompt;
  }

  // Verification Checklist (What Usually Lies)
  const proofEl = $('#proof-list');
  if (proofEl) {
    const items = isEn ? result.verification.en : result.verification.zh;
    proofEl.innerHTML = items
      .map((item, idx) => {
        const checked = state.checkedProofs.has(idx);
        return `
          <li class="proof-item ${checked ? 'is-checked' : ''}" data-proof-idx="${idx}" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" tabindex="0">
            <span class="proof-check" aria-hidden="true">${checked ? '✓' : ''}</span>
            <span class="proof-text">
              <span class="proof-lie-tag">[${escapeHtml(item.lie)}]</span>
              ${escapeHtml(item.check)}
            </span>
          </li>`;
      })
      .join('');
  }
}

/* ---------- 16 Principles Drawer ---------- */
function renderPrinciplesDrawer() {
  const filterRow = $('#drawer-filter-row');
  if (filterRow) {
    const chips = [
      { id: 'all', label: '全部 16 条' },
      ...MOVES.map((m) => ({ id: m.id, label: m.zh })),
    ];
    filterRow.innerHTML = chips
      .map(
        (c) => `
          <button
            type="button"
            class="filter-chip ${state.drawerMoveFilter === c.id ? 'is-active' : ''}"
            data-move-filter="${c.id}"
          >${c.label}</button>`
      )
      .join('');
  }

  const listEl = $('#principles-list');
  if (!listEl) return;
  const list = searchPrinciples(state.drawerQuery, state.drawerMoveFilter);
  if (list.length === 0) {
    listEl.innerHTML = `<div class="principle-card"><p class="principle-desc">未匹配到相关原则，试试搜索「root」「减法」「legacy」或「幂等」。</p></div>`;
    return;
  }

  listEl.innerHTML = list
    .map((p) => {
      const pinned = state.pinnedPrinciples.includes(p.id);
      const hl = state.highlightedPrincipleId === p.id;
      return `
        <article class="principle-card ${hl ? 'is-highlighted' : ''}" data-principle-card="${p.id}">
          <div class="principle-card-top">
            <div>
              <span class="principle-num">${String(p.number).padStart(2, '0')}</span>
              <span class="principle-name">${escapeHtml(p.en)} · ${escapeHtml(p.zh)}</span>
            </div>
            <button type="button" class="pin-btn ${pinned ? 'is-pinned' : ''}" data-toggle-pin="${p.id}">
              ${pinned ? '已注入 ✓' : '+ 注入翻译'}
            </button>
          </div>
          <p class="principle-desc">${escapeHtml(p.summaryZh)}</p>
          <p class="principle-anti">常见反模式：${escapeHtml(p.antiPatternZh)}</p>
          <div class="principle-card-foot">
            <span class="principle-slug">poteto/brainmaxxing/brain/principles/${p.id}</span>
          </div>
        </article>`;
    })
    .join('');

  if (state.highlightedPrincipleId) {
    const card = listEl.querySelector(`[data-principle-card="${state.highlightedPrincipleId}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}

/* ---------- Overlay Management (Drawer / API Modal / Share Modal) ---------- */
function closeAllOverlays() {
  $('#overlay-backdrop')?.classList.remove('is-open');
  $('#principles-drawer')?.classList.remove('is-open');
  $('#api-modal')?.classList.remove('is-open');
  $('#share-modal')?.classList.remove('is-open');
  $('#principles-drawer')?.setAttribute('aria-hidden', 'true');
  $('#api-modal')?.setAttribute('aria-hidden', 'true');
  $('#share-modal')?.setAttribute('aria-hidden', 'true');
}

function openPrinciplesDrawer(highlightId = null) {
  closeAllOverlays();
  state.highlightedPrincipleId = highlightId;
  if (highlightId) {
    state.drawerMoveFilter = 'all';
    state.drawerQuery = '';
    const input = $('#drawer-search');
    if (input) input.value = '';
  }
  renderPrinciplesDrawer();
  $('#overlay-backdrop')?.classList.add('is-open');
  const drawer = $('#principles-drawer');
  drawer?.classList.add('is-open');
  drawer?.setAttribute('aria-hidden', 'false');
}

function openApiModal() {
  closeAllOverlays();
  $('#api-base-url').value = state.llmConfig.baseUrl;
  $('#api-model').value = state.llmConfig.model;
  $('#api-key').value = state.llmConfig.apiKey;
  $('#overlay-backdrop')?.classList.add('is-open');
  const modal = $('#api-modal');
  modal?.classList.add('is-open');
  modal?.setAttribute('aria-hidden', 'false');
}

function refreshSharePreview() {
  if (!state.lastResult) return;
  const card = renderShareCard(state.lastResult, {
    ratio: state.shareRatio,
    theme: state.theme,
    lang: state.lang,
  });
  state.lastShareCard = card;
  const img = $('#share-preview-img');
  if (img) {
    img.src = card.dataUrl;
    img.dataset.cardWidth = String(card.width);
    img.dataset.cardHeight = String(card.height);
  }
  const meta = $('#share-meta-text');
  if (meta) {
    meta.textContent = `PNG · ${card.width} × ${card.height}px (2x Retina) · ${state.theme === 'dark' ? '曜石黑' : '暖白画廊'}`;
  }
}

function openShareModal() {
  if (!state.lastResult) {
    showToast('请先生成翻译结果后再导出对比图卡');
    return;
  }
  closeAllOverlays();
  refreshSharePreview();
  $('#overlay-backdrop')?.classList.add('is-open');
  const modal = $('#share-modal');
  modal?.classList.add('is-open');
  modal?.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => syncGlider($('#share-ratio-seg')));
}

function syncEngineStatusUi() {
  const dot = $('#api-status-dot');
  const configured = hasValidLlmConfig();
  if (dot) {
    dot.classList.toggle('is-llm', state.engine === 'llm' && configured);
  }
  const apiLabel = $('#api-btn-label');
  if (apiLabel) {
    apiLabel.textContent = configured ? 'API 已配置' : 'API 设置';
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------- Event Wiring & Boot ---------- */
function wireEvents() {
  document.addEventListener('pointerdown', spawnRipple);

  // Top Language Segmented Switch
  $('#lang-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    state.lang = btn.dataset.lang === 'en' ? 'en' : 'zh';
    $$('[data-lang]', $('#lang-seg')).forEach((b) => {
      const active = b.dataset.lang === state.lang;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#lang-seg'));
    if (state.lastResult) {
      renderResult(state.lastResult);
    }
    if (orb) orb.pulse(500);
  });

  // Top Depth Segmented Switch (精炼 / 深度)
  $('#depth-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-depth]');
    if (!btn) return;
    state.depth = btn.dataset.depth === 'deep' ? 'deep' : 'concise';
    $$('[data-depth]', $('#depth-seg')).forEach((b) => {
      const active = b.dataset.depth === state.depth;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#depth-seg'));
    if ($('#prompt-input')?.value.trim()) {
      runTranslation({ focusOrb: false });
    }
  });

  // Composer Engine Segmented Switch (离线高精 / 外部 LLM)
  $('#engine-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-engine]');
    if (!btn) return;
    const next = btn.dataset.engine === 'llm' ? 'llm' : 'offline';
    if (next === 'llm' && !hasValidLlmConfig()) {
      openApiModal();
      showToast('先配置兼容 API（Key 仅存本地浏览器）');
    }
    state.engine = next;
    $$('[data-engine]', $('#engine-seg')).forEach((b) => {
      const active = b.dataset.engine === state.engine;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#engine-seg'));
    syncEngineStatusUi();
  });

  // Domain Bar
  $('#domain-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-domain]');
    if (!btn) return;
    state.domain = btn.dataset.domain;
    $$('.domain-btn', $('#domain-bar')).forEach((b) => {
      const active = b.dataset.domain === state.domain;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#domain-bar'));
    if ($('#prompt-input')?.value.trim()) {
      runTranslation({ focusOrb: false });
    }
  });

  // Input Area + Cmd/Ctrl+Enter
  const textarea = $('#prompt-input');
  let typingTimer = 0;
  textarea?.addEventListener('input', () => {
    const len = textarea.value.trim().length;
    const charEl = $('#char-count');
    if (charEl) charEl.textContent = `${len} 字`;
    if (orb) {
      orb.setMode('typing');
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        if (!state.translating) orb.setMode('idle');
      }, 900);
    }
  });

  textarea?.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runTranslation();
    }
  });

  $('#btn-translate')?.addEventListener('click', () => runTranslation());

  $('#btn-clear')?.addEventListener('click', () => {
    if (textarea) {
      textarea.value = '';
      textarea.focus();
    }
    const charEl = $('#char-count');
    if (charEl) charEl.textContent = '0 字';
    $$('.example-chip').forEach((c) => c.classList.remove('is-active'));
  });

  // Pinned Principle Removal
  $('#pinned-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-unpin]');
    if (!btn) return;
    const id = btn.dataset.unpin;
    state.pinnedPrinciples = state.pinnedPrinciples.filter((p) => p !== id);
    renderPinnedBar();
    if ($('#prompt-input')?.value.trim()) runTranslation({ focusOrb: false });
  });

  // Example Chips Click -> Fill & Translate
  $('#examples-grid')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-example-id]');
    if (!chip) return;
    const ex = EXAMPLES.find((item) => item.id === chip.dataset.exampleId);
    if (!ex) return;
    $$('.example-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    if (textarea) textarea.value = ex.input;
    state.domain = 'auto';
    renderDomainBar();
    runTranslation();
  });

  // Right Column Principle Capsule Click -> Open Drawer Highlighted
  $('#matched-capsules')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-principle]');
    if (!btn) return;
    openPrinciplesDrawer(btn.dataset.openPrinciple);
  });

  // Copy Prompt Button
  $('#btn-copy')?.addEventListener('click', async () => {
    if (!state.lastResult) return;
    const text = state.lang === 'en' ? state.lastResult.prompts.en : state.lastResult.prompts.zh;
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制精炼提示词到剪贴板');
    } catch {
      const helper = document.createElement('textarea');
      helper.value = text;
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      helper.remove();
      showToast('已复制精炼提示词');
    }
  });

  // Copy Prompt + Checklist Button
  $('#btn-copy-proof')?.addEventListener('click', async () => {
    if (!state.lastResult) return;
    const list = state.lang === 'en' ? state.lastResult.verification.en : state.lastResult.verification.zh;
    const text = list.map((i) => `- [ ] [${i.lie}] ${i.check}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制实证验收清单');
    } catch {
      showToast('剪贴板受限，请手动选择复制');
    }
  });

  // Proof Checklist Toggle
  $('#proof-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-proof-idx]');
    if (!item) return;
    const idx = Number(item.dataset.proofIdx);
    if (state.checkedProofs.has(idx)) {
      state.checkedProofs.delete(idx);
    } else {
      state.checkedProofs.add(idx);
    }
    if (state.lastResult) renderResult(state.lastResult);
  });

  // Top Bar Controls
  $('#btn-principles')?.addEventListener('click', () => openPrinciplesDrawer(null));
  $('#btn-api')?.addEventListener('click', () => openApiModal());
  $('#btn-theme')?.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  // Share Card Export Modal
  $('#btn-share')?.addEventListener('click', () => openShareModal());
  $('#share-ratio-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ratio]');
    if (!btn) return;
    state.shareRatio = btn.dataset.ratio === '16:9' ? '16:9' : '3:4';
    $$('[data-ratio]', $('#share-ratio-seg')).forEach((b) => {
      const active = b.dataset.ratio === state.shareRatio;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#share-ratio-seg'));
    refreshSharePreview();
  });
  $('#btn-download-share')?.addEventListener('click', () => {
    if (!state.lastShareCard) refreshSharePreview();
    downloadShareCard(state.lastShareCard);
    showToast(`已导出 ${state.shareRatio} 高清对比图卡 PNG`);
  });

  // Drawer Search & Filter & Pin
  $('#drawer-search')?.addEventListener('input', (e) => {
    state.drawerQuery = e.target.value;
    state.highlightedPrincipleId = null;
    renderPrinciplesDrawer();
  });

  $('#drawer-filter-row')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-move-filter]');
    if (!chip) return;
    state.drawerMoveFilter = chip.dataset.moveFilter;
    state.highlightedPrincipleId = null;
    renderPrinciplesDrawer();
  });

  $('#principles-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-pin]');
    if (!btn) return;
    const id = btn.dataset.togglePin;
    if (state.pinnedPrinciples.includes(id)) {
      state.pinnedPrinciples = state.pinnedPrinciples.filter((x) => x !== id);
      showToast('已取消注入该原则');
    } else if (state.pinnedPrinciples.length >= 3) {
      showToast('最多同时手动注入 3 条原则（保持 /no-prose 高密度）');
      return;
    } else {
      state.pinnedPrinciples = [...state.pinnedPrinciples, id];
      showToast(`已注入原则：${PRINCIPLE_BY_ID[id]?.en || id}`);
    }
    renderPinnedBar();
    renderPrinciplesDrawer();
    if ($('#prompt-input')?.value.trim()) runTranslation({ focusOrb: false });
  });

  // API Modal Presets & Save
  $('#preset-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const preset = LLM_PRESETS[btn.dataset.preset];
    if (!preset) return;
    $('#api-base-url').value = preset.baseUrl;
    $('#api-model').value = preset.model;
    showToast(`已填充 ${preset.label} 接口模板`);
  });

  $('#btn-api-save')?.addEventListener('click', () => {
    saveLlmConfig({
      baseUrl: $('#api-base-url').value,
      model: $('#api-model').value,
      apiKey: $('#api-key').value,
    });
    syncEngineStatusUi();
    closeAllOverlays();
    showToast(hasValidLlmConfig() ? 'API 配置已保存至本地浏览器' : '配置已清空，保持免 Key 离线模式');
  });

  $('#btn-api-clear')?.addEventListener('click', () => {
    saveLlmConfig({ baseUrl: '', model: '', apiKey: '' });
    $('#api-base-url').value = '';
    $('#api-model').value = '';
    $('#api-key').value = '';
    state.engine = 'offline';
    $$('[data-engine]', $('#engine-seg')).forEach((b) => {
      const active = b.dataset.engine === 'offline';
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#engine-seg'));
    syncEngineStatusUi();
    showToast('已清除本地保存的 API Key');
  });

  // Close overlays
  $('#overlay-backdrop')?.addEventListener('click', closeAllOverlays);
  $$('[data-close-overlay]').forEach((btn) => btn.addEventListener('click', closeAllOverlays));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllOverlays();
  });

  window.addEventListener('resize', () => {
    requestAnimationFrame(syncAllGliders);
  });
}

function boot() {
  const savedTheme = (() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.THEME);
    } catch {
      return null;
    }
  })();

  orb = createPotetoOrb($('#poteto-orb'));
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light', false);
  renderDomainBar();
  renderExamples();
  renderPinnedBar();
  syncEngineStatusUi();
  wireEvents();
  bindCardSheen();
  bindPointerPull('.capsule-btn, .ui-btn-primary', 2.8);

  // Pre-load first hero example so first-screen workspace is immediately alive
  const first = EXAMPLES[0];
  const textarea = $('#prompt-input');
  if (textarea && first) {
    textarea.value = first.input;
    const firstChip = $(`[data-example-id="${first.id}"]`);
    if (firstChip) firstChip.classList.add('is-active');
    runTranslation({ focusOrb: false });
  }

  requestAnimationFrame(syncAllGliders);
}

boot();
