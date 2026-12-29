/**
 * Poteto Prompt Translator — Fast, Eye-Level Interactive Controller
 * - Layout: Input LEFT -> Translated Result RIGHT (front & center, zero hunting!)
 * - Speed: 0ms one-click viral presets + 5ms instant rule draft + warm persistent local Agent SSE streaming (~5s, <2ms cached)
 * - ZERO API Key modal, ZERO clutter
 */

import { DOMAINS, MOVES, PRINCIPLES, PRINCIPLE_BY_ID, QUICK_PRESETS } from './poteto-kb.js';
import { searchPrinciples, streamLocalAgentTranslation, translateOffline } from './translator-engine.js';
import { createPotetoOrb } from './orb-webgl.js';
import { downloadShareCard, renderShareCard } from './share-card.js';

const STORAGE_KEYS = Object.freeze({
  THEME: 'poteto_ui_mode_v1',
  SPEED: 'poteto_speed_mode_v1',
});

const state = {
  theme: 'light',
  lang: 'zh',
  depth: 'concise',
  speedMode: 'hybrid', // 'hybrid' (5ms draft + warm AI stream) | 'instant' (pure 5ms)
  domain: 'auto',
  presetCat: 'all',
  activePresetHint: '',
  pinnedPrinciples: [],
  drawerMoveFilter: 'all',
  drawerQuery: '',
  highlightedPrincipleId: null,
  shareRatio: '3:4',
  checkedProofs: new Set(),
  lastResult: null,
  lastShareCard: null,
  localAgentAvailable: false,
  localAgentWarmed: false,
  localAgentName: '',
  streaming: false,
};

let orb = null;
let toastTimer = 0;
let activeController = null;
let elapsedTimer = 0;

/* ---------- Helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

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

async function copyText(text, successMsg = '已复制到剪贴板') {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const helper = document.createElement('textarea');
    helper.value = text;
    document.body.appendChild(helper);
    helper.select();
    document.execCommand('copy');
    helper.remove();
    showToast(successMsg);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------- Probe Warm Local Agent ---------- */
async function probeLocalAgent() {
  const dot = $('#agent-status-dot');
  const label = $('#agent-status-label');
  const hint = $('#composer-engine-hint');

  try {
    const res = await fetch('/api/agent-status', { cache: 'no-store' });
    if (!res.ok) throw new Error('static');
    const json = await res.json();
    if (json?.ok && json.available && json.activeAgent) {
      state.localAgentAvailable = true;
      state.localAgentWarmed = Boolean(json.warmed);
      state.localAgentName = json.activeAgent.name;
      if (dot) dot.classList.remove('is-offline');
      if (label) label.textContent = json.warmed ? '本机 AI 已预热' : '本机 AI 就绪';
      if (hint) {
        hint.textContent = state.speedMode === 'instant'
          ? '纯秒出模式 · <5ms 瞬时直出'
          : '免 Key · 0.01s 秒出初稿 + 本机预热 AI 流式精修';
      }
      // Poll once after 4s if still warming so pill updates to "已预热"
      if (!json.warmed) {
        setTimeout(() => probeLocalAgent().catch(() => {}), 4200);
      }
      return;
    }
  } catch {
    // Pure static hosting (GitHub Pages)
  }

  state.localAgentAvailable = false;
  state.localAgentWarmed = false;
  if (dot) dot.classList.add('is-offline');
  if (label) label.textContent = '极速离线模式';
  if (hint) hint.textContent = '纯静态环境 · 5ms 本地规则秒出';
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

function bindPointerPull(selector, maxPull = 2.6) {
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
    const wake = () => { if (!rafId) rafId = requestAnimationFrame(tick); };

    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      tx = Math.max(-maxPull, Math.min(maxPull, (((e.clientX - r.left) / r.width - 0.5) * 2) * maxPull));
      ty = Math.max(-maxPull, Math.min(maxPull, (((e.clientY - r.top) / r.height - 0.5) * 2) * maxPull));
      wake();
    });
    const reset = () => { tx = 0; ty = 0; wake(); };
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
  const btn = e.target.closest('.ui-btn, .capsule-btn, .modal-btn, .principle-badge, .qp-btn');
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

/* ---------- Shared Spring Gliders ---------- */
function syncGlider(container) {
  if (!container) return;
  const glider = $('.seg-glider', container);
  const active = $('.is-active', container);
  if (!glider || !active) return;
  glider.style.width = `${active.offsetWidth}px`;
  glider.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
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
    const label = $('.theme-label', btn);
    if (label) label.textContent = state.theme === 'dark' ? '日间' : '夜色';
  }
  if (orb) orb.setDark(state.theme === 'dark');
  if (persist) {
    try { localStorage.setItem(STORAGE_KEYS.THEME, state.theme); } catch { /* ignore */ }
  }
  if ($('#share-modal')?.classList.contains('is-open')) refreshSharePreview();
}

/* ---------- Domain Bar, Quick Presets, Pinned Bar ---------- */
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

function renderQuickPresets() {
  const grid = $('#quick-presets-grid');
  if (!grid) return;
  const filtered = state.presetCat === 'all'
    ? QUICK_PRESETS
    : QUICK_PRESETS.filter((p) => p.category === state.presetCat);

  grid.innerHTML = filtered
    .map(
      (p) => `
        <article class="qp-card" data-qp-id="${p.id}">
          <div class="qp-top">
            <div class="qp-head-left">
              <span class="qp-title">${escapeHtml(p.titleZh)} · ${escapeHtml(p.titleEn)}</span>
              <span class="qp-desc">${escapeHtml(p.descZh)}</span>
            </div>
            <span class="qp-badge" title="${escapeHtml(p.source || '')}">${escapeHtml(p.badge)}</span>
          </div>

          <div class="qp-full-stack">
            <div class="qp-lang-block">
              <div class="qp-lang-head">
                <span class="qp-lang-tag">EN 原文（所见即所复制）</span>
                <button type="button" class="qp-mini-copy is-primary" data-qp-copy-en="${p.id}">复制英文原文</button>
              </div>
              <pre class="qp-full-text is-mono">${escapeHtml(p.originalEn)}</pre>
            </div>

            <div class="qp-lang-block">
              <div class="qp-lang-head">
                <span class="qp-lang-tag">中文完整版（所见即所复制）</span>
                <button type="button" class="qp-mini-copy" data-qp-copy-zh="${p.id}">复制中文版</button>
              </div>
              <pre class="qp-full-text">${escapeHtml(p.promptZh)}</pre>
            </div>
          </div>

          <div class="qp-foot">
            <span class="qp-source">来源：${escapeHtml(p.source || 'Lauren Tan (@poteto)')}</span>
            <button type="button" class="qp-btn qp-btn-apply" data-qp-apply="${p.id}">套用到上方大白话</button>
          </div>
        </article>`
    )
    .join('');
}

function renderPinnedBar() {
  const bar = $('#pinned-bar');
  if (!bar) return;
  const tags = [];
  if (state.activePresetHint) {
    tags.push(`
      <span class="pinned-tag is-preset">
        <span>套用：${escapeHtml(state.activePresetHint)}</span>
        <button type="button" class="pinned-remove" data-clear-preset aria-label="取消套用">×</button>
      </span>`);
  }
  state.pinnedPrinciples.forEach((id) => {
    const p = PRINCIPLE_BY_ID[id];
    if (!p) return;
    tags.push(`
      <span class="pinned-tag">
        <span>${escapeHtml(p.en)}</span>
        <button type="button" class="pinned-remove" data-unpin="${p.id}" aria-label="移除 ${escapeHtml(p.en)}">×</button>
      </span>`);
  });

  if (!tags.length) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;
  bar.innerHTML = `<span class="pinned-label">已注入</span>${tags.join('')}`;
}

/* ---------- Core Translation: 5ms Instant First Draft + Live Warm Agent SSE Stream ---------- */
function flashResultBox() {
  const card = $('.result-hero-card');
  if (!card) return;
  card.classList.remove('is-flashed');
  void card.offsetWidth;
  card.classList.add('is-flashed');
}

function setStreamingUi(streaming, { badgeText = '' } = {}) {
  state.streaming = streaming;
  const cancelBtn = $('#btn-cancel');
  const badge = $('#result-speed-badge');
  const outEl = $('#prompt-output');

  clearInterval(elapsedTimer);
  if (cancelBtn) cancelBtn.hidden = !streaming;
  if (outEl) outEl.classList.toggle('is-streaming', streaming);

  if (streaming) {
    const startMs = Date.now();
    if (badge) {
      badge.classList.add('is-live');
      badge.textContent = badgeText || '本机 AI 精修中 · 0.0s';
    }
    elapsedTimer = setInterval(() => {
      const sec = ((Date.now() - startMs) / 1000).toFixed(1);
      if (badge) badge.textContent = `本机 AI 精修中 · ${sec}s`;
    }, 100);
  } else if (badge) {
    badge.classList.remove('is-live');
    if (badgeText) badge.textContent = badgeText;
  }
}

async function runTranslation({ allowAiStream = true, focusOrb = true, silent = false } = {}) {
  const textarea = $('#prompt-input');
  const raw = textarea ? textarea.value : '';
  const charEl = $('#char-count');
  if (charEl) charEl.textContent = `${raw.trim().length} 字`;

  if (!raw.trim()) {
    showToast('先输入一句大白话，或直接点下方高频快捷指令');
    return;
  }

  // Cancel previous in-flight stream immediately
  if (activeController) {
    activeController.abort();
    activeController = null;
  }

  const t0 = performance.now();
  const opts = {
    domain: state.domain,
    lang: state.lang,
    depth: state.depth,
    presetHint: state.activePresetHint,
    pinnedPrinciples: state.pinnedPrinciples,
  };

  // STEP 1 (<5ms): INSTANT usable draft right in the big top-right result box!
  const instant = translateOffline(raw, opts);
  if (!instant.ok) {
    showToast(instant.error || '翻译失败');
    return;
  }
  const instantMs = Math.max(1, Math.round(performance.now() - t0));
  state.lastResult = instant;
  state.checkedProofs.clear();
  renderResult(instant, { speedBadge: `秒出可用 · ${instantMs}ms` });
  flashResultBox();
  if (orb && focusOrb) orb.pulse(550);

  const shouldStream = allowAiStream && state.speedMode === 'hybrid' && state.localAgentAvailable;
  if (!shouldStream) {
    if (!silent) showToast(`已秒出翻译（${instantMs}ms），可直接复制`);
    return;
  }

  // STEP 2 (~4-6s warm, ~1ms cached): Live SSE Streaming refinement from warm persistent `agy`!
  activeController = new AbortController();
  setStreamingUi(true, { badgeText: '秒出已就绪 · AI 实时精修中…' });
  if (orb && focusOrb) orb.setMode('thinking');

  const outEl = $('#prompt-output');
  let receivedFirstDelta = false;

  const refined = await streamLocalAgentTranslation(raw, opts, {
    signal: activeController.signal,
    onDelta: (partialText) => {
      if (!receivedFirstDelta) {
        receivedFirstDelta = true;
        flashResultBox();
      }
      if (outEl) {
        outEl.textContent = partialText;
        outEl.scrollTop = outEl.scrollHeight;
      }
    },
  });

  activeController = null;
  if (orb) {
    orb.setMode('idle');
    orb.pulse(800);
  }

  if (refined.aborted) {
    setStreamingUi(false, { badgeText: '已保留极速初稿' });
    if (state.lastResult && outEl) {
      outEl.textContent = state.lang === 'en' ? state.lastResult.prompts.en : state.lastResult.prompts.zh;
    }
    showToast('已停止 AI 精修，保留当前可用结果');
    return;
  }

  if (refined.mode === 'local-agent') {
    state.lastResult = refined;
    const badgeText = refined.cached
      ? '命中缓存 · 1ms'
      : `本机 AI 精修完成 · ${(refined.elapsedMs / 1000).toFixed(1)}s`;
    setStreamingUi(false, { badgeText });
    renderResult(refined, { speedBadge: badgeText });
    if (!silent) showToast(refined.cached ? '秒出（命中极速缓存）' : `本机 AI 流式精修完成（${(refined.elapsedMs / 1000).toFixed(1)}s）`);
  } else {
    setStreamingUi(false, { badgeText: `极速规则版 · ${instantMs}ms` });
  }
}

function renderResult(result, { speedBadge = '' } = {}) {
  if (!result) return;
  const isEn = state.lang === 'en';
  const activePrompt = isEn ? result.prompts.en : result.prompts.zh;
  result.activePrompt = activePrompt;

  const outEl = $('#prompt-output');
  if (outEl) {
    outEl.textContent = activePrompt;
    outEl.scrollTop = 0;
  }

  const badge = $('#result-speed-badge');
  if (badge && speedBadge) badge.textContent = speedBadge;

  const metricsEl = $('#details-metrics');
  if (metricsEl) {
    const dom = isEn ? result.domain.en : result.domain.zh;
    metricsEl.textContent = `${dom} · ${result.input.length}→${activePrompt.length} · ${result.metrics.signalText}`;
  }

  const diagEl = $('#diagnosis-line');
  if (diagEl) diagEl.textContent = isEn ? result.diagnosis.en : result.diagnosis.zh;

  const banner = $('#engine-banner');
  if (banner) {
    if (result.truncated) {
      banner.hidden = false;
      banner.textContent = '输入超过 4000 字上限，已按核心前 4000 字截断处理。';
    } else {
      banner.hidden = true;
      banner.textContent = '';
    }
  }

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
    const chips = [{ id: 'all', label: '全部 16 条' }, ...MOVES.map((m) => ({ id: m.id, label: m.zh }))];
    filterRow.innerHTML = chips
      .map(
        (c) => `
          <button type="button" class="filter-chip ${state.drawerMoveFilter === c.id ? 'is-active' : ''}" data-move-filter="${c.id}">
            ${c.label}
          </button>`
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
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/* ---------- Overlays ---------- */
function closeAllOverlays() {
  $('#overlay-backdrop')?.classList.remove('is-open');
  $('#principles-drawer')?.classList.remove('is-open');
  $('#share-modal')?.classList.remove('is-open');
  $('#principles-drawer')?.setAttribute('aria-hidden', 'true');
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
    showToast('先翻译一条内容后再导出图卡');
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

/* ---------- Events & Boot ---------- */
function wireEvents() {
  document.addEventListener('pointerdown', spawnRipple);

  // Language switch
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
    renderQuickPresets();
    if (state.lastResult) renderResult(state.lastResult);
    if (orb) orb.pulse(450);
  });

  // Depth switch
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
    if ($('#prompt-input')?.value.trim()) runTranslation({ allowAiStream: true, silent: true });
  });

  // Speed mode switch (秒出+AI精修 / 纯秒出)
  $('#speed-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-speed]');
    if (!btn) return;
    state.speedMode = btn.dataset.speed === 'instant' ? 'instant' : 'hybrid';
    try { localStorage.setItem(STORAGE_KEYS.SPEED, state.speedMode); } catch { /* ignore */ }
    $$('[data-speed]', $('#speed-seg')).forEach((b) => {
      const active = b.dataset.speed === state.speedMode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    syncGlider($('#speed-seg'));
    const hint = $('#composer-engine-hint');
    if (hint) {
      hint.textContent = state.speedMode === 'instant'
        ? '纯秒出模式 · <5ms 瞬时直出'
        : '免 Key · 0.01s 秒出初稿 + 本机预热 AI 流式精修';
    }
    showToast(state.speedMode === 'instant' ? '已切至「纯秒出」模式（5ms 零等待）' : '已切至「秒出 + 本机 AI 实时精修」');
  });

  // Domain switch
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
    if ($('#prompt-input')?.value.trim()) runTranslation({ allowAiStream: false, focusOrb: false, silent: true });
  });

  // Input & Cmd+Enter
  const textarea = $('#prompt-input');
  let typingTimer = 0;
  textarea?.addEventListener('input', () => {
    const len = textarea.value.trim().length;
    const charEl = $('#char-count');
    if (charEl) charEl.textContent = `${len} 字`;
    if (orb) {
      orb.setMode('typing');
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { if (!state.streaming) orb.setMode('idle'); }, 800);
    }
  });

  textarea?.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runTranslation({ allowAiStream: true });
    }
  });

  $('#btn-translate')?.addEventListener('click', () => runTranslation({ allowAiStream: true }));

  $('#btn-cancel')?.addEventListener('click', () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  });

  $('#btn-clear')?.addEventListener('click', () => {
    if (textarea) {
      textarea.value = '';
      textarea.focus();
    }
    state.activePresetHint = '';
    renderPinnedBar();
    const charEl = $('#char-count');
    if (charEl) charEl.textContent = '0 字';
  });

  // Quick Presets Category Filter
  $('#preset-cat-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset-cat]');
    if (!btn) return;
    state.presetCat = btn.dataset.presetCat;
    $$('[data-preset-cat]', $('#preset-cat-row')).forEach((b) => {
      b.classList.toggle('is-active', b.dataset.presetCat === state.presetCat);
    });
    renderQuickPresets();
  });

  // Quick Presets: 100% WYSIWYG Copy EN / Copy ZH OR Apply to Top Input!
  $('#quick-presets-grid')?.addEventListener('click', (e) => {
    const copyEnBtn = e.target.closest('[data-qp-copy-en]');
    if (copyEnBtn) {
      const preset = QUICK_PRESETS.find((p) => p.id === copyEnBtn.dataset.qpCopyEn);
      if (!preset) return;
      copyText(preset.originalEn, `已原样复制英文原文「${preset.badge}」`);
      const outEl = $('#prompt-output');
      if (outEl) outEl.textContent = preset.originalEn;
      const badge = $('#result-speed-badge');
      if (badge) badge.textContent = `${preset.badge} · 英文原文`;
      flashResultBox();
      return;
    }

    const copyZhBtn = e.target.closest('[data-qp-copy-zh]');
    if (copyZhBtn) {
      const preset = QUICK_PRESETS.find((p) => p.id === copyZhBtn.dataset.qpCopyZh);
      if (!preset) return;
      copyText(preset.promptZh, `已原样复制中文版「${preset.titleZh}」`);
      const outEl = $('#prompt-output');
      if (outEl) outEl.textContent = preset.promptZh;
      const badge = $('#result-speed-badge');
      if (badge) badge.textContent = `${preset.badge} · 中文完整版`;
      flashResultBox();
      return;
    }

    const applyBtn = e.target.closest('[data-qp-apply]');
    if (applyBtn) {
      const preset = QUICK_PRESETS.find((p) => p.id === applyBtn.dataset.qpApply);
      if (!preset) return;
      const userText = textarea?.value.trim() || '';
      const presetText = state.lang === 'en' ? preset.promptEn : preset.promptZh;

      if (!userText) {
        // Empty input: immediately place ready-to-use preset in result box + copy prompt ready
        const outEl = $('#prompt-output');
        if (outEl) outEl.textContent = presetText;
        const badge = $('#result-speed-badge');
        if (badge) badge.textContent = `已加载「${preset.titleZh}」· 0ms`;
        flashResultBox();
        showToast(`已载入「${preset.titleZh}」，点右上角一键复制或输入你的需求再融合`);
        return;
      }

      // Fuse user's plain request + chosen @poteto preset!
      state.activePresetHint = `${preset.titleZh} (${preset.titleEn})`;
      renderPinnedBar();
      runTranslation({ allowAiStream: true });
    }
  });

  // Pinned bar unpin
  $('#pinned-bar')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear-preset]')) {
      state.activePresetHint = '';
      renderPinnedBar();
      if ($('#prompt-input')?.value.trim()) runTranslation({ allowAiStream: false, silent: true });
      return;
    }
    const btn = e.target.closest('[data-unpin]');
    if (!btn) return;
    state.pinnedPrinciples = state.pinnedPrinciples.filter((p) => p !== btn.dataset.unpin);
    renderPinnedBar();
    if ($('#prompt-input')?.value.trim()) runTranslation({ allowAiStream: false, silent: true });
  });

  $('#matched-capsules')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-principle]');
    if (!btn) return;
    openPrinciplesDrawer(btn.dataset.openPrinciple);
  });

  $('#btn-copy')?.addEventListener('click', () => {
    const text = $('#prompt-output')?.textContent?.trim();
    if (!text) return;
    copyText(text, '已复制翻译结果，直接粘贴给 AI 即可');
  });

  $('#btn-copy-proof')?.addEventListener('click', () => {
    if (!state.lastResult) return;
    const list = state.lang === 'en' ? state.lastResult.verification.en : state.lastResult.verification.zh;
    const text = list.map((i) => `- [ ] [${i.lie}] ${i.check}`).join('\n');
    copyText(text, '已复制实证验收清单');
  });

  $('#proof-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-proof-idx]');
    if (!item) return;
    const idx = Number(item.dataset.proofIdx);
    if (state.checkedProofs.has(idx)) state.checkedProofs.delete(idx);
    else state.checkedProofs.add(idx);
    if (state.lastResult) renderResult(state.lastResult);
  });

  $('#btn-principles')?.addEventListener('click', () => openPrinciplesDrawer(null));
  $('#btn-theme')?.addEventListener('click', () => applyTheme(state.theme === 'dark' ? 'light' : 'dark'));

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
      showToast('最多同时注入 3 条原则（保持 /no-prose 高密度）');
      return;
    } else {
      state.pinnedPrinciples = [...state.pinnedPrinciples, id];
      showToast(`已注入原则：${PRINCIPLE_BY_ID[id]?.en || id}`);
    }
    renderPinnedBar();
    renderPrinciplesDrawer();
    if ($('#prompt-input')?.value.trim()) runTranslation({ allowAiStream: false, silent: true });
  });

  $('#overlay-backdrop')?.addEventListener('click', closeAllOverlays);
  $$('[data-close-overlay]').forEach((btn) => btn.addEventListener('click', closeAllOverlays));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllOverlays(); });
  window.addEventListener('resize', () => requestAnimationFrame(syncAllGliders));
}

async function boot() {
  const savedTheme = (() => { try { return localStorage.getItem(STORAGE_KEYS.THEME); } catch { return null; } })();
  const savedSpeed = (() => { try { return localStorage.getItem(STORAGE_KEYS.SPEED); } catch { return null; } })();
  if (savedSpeed === 'instant' || savedSpeed === 'hybrid') {
    state.speedMode = savedSpeed;
    $$('[data-speed]', $('#speed-seg')).forEach((b) => {
      const active = b.dataset.speed === state.speedMode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  orb = createPotetoOrb($('#poteto-orb'));
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light', false);
  renderDomainBar();
  renderQuickPresets();
  renderPinnedBar();
  wireEvents();
  bindCardSheen();
  bindPointerPull('.capsule-btn, .ui-btn-primary', 2.6);

  // Instant first-screen demo so user sees Input -> Result side-by-side immediately on open
  const textarea = $('#prompt-input');
  if (textarea) {
    textarea.value = '帮我把这个工作台页面改得高级一点、丝滑一点，看起来别像 AI 写的廉价模板';
    runTranslation({ allowAiStream: false, focusOrb: false, silent: true });
  }

  requestAnimationFrame(syncAllGliders);
  await probeLocalAgent();
}

boot();
