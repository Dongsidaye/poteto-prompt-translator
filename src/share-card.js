/**
 * Poteto Prompt Translator — 2x Retina Share Card Exporter (PNG)
 * Supports:
 * - '3:4' Xiaohongshu / Moments vertical editorial card (1200x1600 @2x)
 * - '16:9' Landscape presentation / deck comparison card (1920x1080 @2x)
 */

const CARD_SPECS = Object.freeze({
  '3:4': { logicalW: 600, logicalH: 800, scale: 2 },
  '16:9': { logicalW: 960, logicalH: 540, scale: 2 },
});

const PALETTES = Object.freeze({
  light: {
    canvasBg: '#F6F3EC',
    orbA: 'rgba(226, 206, 178, 0.65)',
    orbB: 'rgba(202, 220, 212, 0.45)',
    islandBg: 'rgba(255, 253, 249, 0.86)',
    islandBorder: 'rgba(28, 24, 18, 0.11)',
    cardBg: 'rgba(255, 255, 255, 0.86)',
    cardAfterBg: 'rgba(255, 254, 251, 0.96)',
    cardBorder: 'rgba(28, 24, 18, 0.09)',
    text1: '#1D1D1F',
    text2: 'rgba(29, 29, 31, 0.72)',
    text3: 'rgba(29, 29, 31, 0.48)',
    warm: '#A65D37',
    warmSoft: 'rgba(166, 93, 55, 0.11)',
    warmBorder: 'rgba(166, 93, 55, 0.28)',
    sage: '#2E6B54',
    sageSoft: 'rgba(46, 107, 84, 0.11)',
    sageBorder: 'rgba(46, 107, 84, 0.28)',
    divider: 'rgba(28, 24, 18, 0.09)',
  },
  dark: {
    canvasBg: '#161615',
    orbA: 'rgba(128, 92, 62, 0.28)',
    orbB: 'rgba(66, 104, 90, 0.24)',
    islandBg: 'rgba(30, 29, 27, 0.90)',
    islandBorder: 'rgba(255, 248, 238, 0.14)',
    cardBg: 'rgba(255, 250, 242, 0.055)',
    cardAfterBg: 'rgba(255, 250, 242, 0.085)',
    cardBorder: 'rgba(255, 248, 238, 0.12)',
    text1: '#F8F5EF',
    text2: 'rgba(235, 229, 220, 0.76)',
    text3: 'rgba(214, 206, 196, 0.50)',
    warm: '#E09A6F',
    warmSoft: 'rgba(224, 154, 111, 0.15)',
    warmBorder: 'rgba(224, 154, 111, 0.34)',
    sage: '#73C2A1',
    sageSoft: 'rgba(115, 194, 161, 0.14)',
    sageBorder: 'rgba(115, 194, 161, 0.32)',
    divider: 'rgba(255, 248, 238, 0.11)',
  },
});

const FONT_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif';
const FONT_MONO = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const LEADING_BANNED_PUNCT = new Set([
  ',', '.', ';', ':', '!', '?', ')', ']', '}', '%',
  '，', '。', '；', '：', '、', '！', '？', '）', '】', '》', '」', '』', '”', '’', '…', '·',
]);

const TRAILING_BANNED_PUNCT = new Set(['(', '[', '{', '（', '【', '《', '「', '『', '“', '‘']);

function tokenizeParagraph(para) {
  const raw = [];
  const tokenRe = /\s+|[/@#]?[A-Za-z0-9_'-]+(?:[.:/-][A-Za-z0-9_'-]+)*|./gu;
  let match;
  while ((match = tokenRe.exec(para)) !== null) {
    raw.push(match[0]);
  }

  // Glue trailing/closing punctuation (避头标点) onto the preceding non-space token
  const pass1 = [];
  for (const tok of raw) {
    if (
      tok.length === 1 &&
      LEADING_BANNED_PUNCT.has(tok) &&
      pass1.length > 0 &&
      !/^\s+$/.test(pass1[pass1.length - 1])
    ) {
      pass1[pass1.length - 1] += tok;
    } else {
      pass1.push(tok);
    }
  }

  // Glue opening brackets/quotes (避尾标点) onto the following non-space token
  const tokens = [];
  for (let i = 0; i < pass1.length; i++) {
    const tok = pass1[i];
    if (
      tok.length === 1 &&
      TRAILING_BANNED_PUNCT.has(tok) &&
      i + 1 < pass1.length &&
      !/^\s+$/.test(pass1[i + 1])
    ) {
      pass1[i + 1] = tok + pass1[i + 1];
    } else {
      tokens.push(tok);
    }
  }
  return tokens;
}

function splitOversizedToken(ctx, token, maxWidth) {
  const parts = [];
  let buf = '';
  for (const ch of token) {
    const next = buf + ch;
    if (ctx.measureText(next).width > maxWidth && buf.length > 0) {
      if (LEADING_BANNED_PUNCT.has(ch) && buf.length > 1) {
        const lastChar = buf.slice(-1);
        parts.push(buf.slice(0, -1));
        buf = lastChar + ch;
      } else {
        parts.push(buf);
        buf = ch;
      }
    } else {
      buf = next;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

export function wrapTextLines(ctx, text, maxWidth, maxLines) {
  const limit = Math.max(1, Number(maxLines) || 1);
  const paragraphs = String(text || '').split('\n');
  const lines = [];
  let truncated = false;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx];
    if (para.trim() === '') {
      const hasMoreContent = paragraphs.slice(pIdx + 1).some((p) => p.trim() !== '');
      if (lines.length > 0 && lines[lines.length - 1] !== '' && hasMoreContent) {
        if (lines.length + 1 >= limit) {
          truncated = true;
          break;
        }
        lines.push('');
      }
      continue;
    }

    const tokens = tokenizeParagraph(para);
    let current = '';

    for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
      const tok = tokens[tIdx];
      const isSpace = /^\s+$/.test(tok);

      if (isSpace && current === '') {
        continue;
      }

      const next = current + tok;
      if (ctx.measureText(next).width <= maxWidth) {
        current = next;
        continue;
      }

      if (current.length > 0) {
        lines.push(current.trimEnd());
        current = '';
        if (lines.length >= limit) {
          truncated = true;
          break;
        }
        if (isSpace) {
          continue;
        }
      }

      if (ctx.measureText(tok).width <= maxWidth) {
        current = tok;
      } else {
        const pieces = splitOversizedToken(ctx, tok, maxWidth);
        for (let k = 0; k < pieces.length; k++) {
          const piece = pieces[k];
          if (k < pieces.length - 1) {
            lines.push(piece);
            if (lines.length >= limit) {
              truncated = true;
              break;
            }
          } else {
            current = piece;
          }
        }
        if (truncated) break;
      }
    }

    if (truncated) break;

    if (current.trim().length > 0) {
      if (lines.length >= limit) {
        truncated = true;
        break;
      }
      lines.push(current.trimEnd());
    }

    if (lines.length >= limit && paragraphs.slice(pIdx + 1).some((p) => p.trim() !== '')) {
      truncated = true;
      break;
    }
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1].trimEnd();
    let trimmedChars = false;
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
      trimmedChars = true;
    }
    // If we trimmed into the middle of an ASCII word, step back to the preceding whitespace boundary
    if (trimmedChars && /[A-Za-z0-9_-]$/.test(last)) {
      const wsIdx = last.lastIndexOf(' ');
      if (wsIdx > Math.floor(last.length * 0.45)) {
        last = last.slice(0, wsIdx);
      }
    }
    last = last.replace(/[\s.,;:!?\-–—，。；：、！？（【《「『(]+$/u, '').trimEnd();
    if (!last) {
      last = lines[lines.length - 1].slice(0, 1);
    }
    if (!last.endsWith('…')) {
      lines[lines.length - 1] = `${last}…`;
    }
  }

  return lines.slice(0, limit);
}

export function buildShareCardCopy(result, opts = {}) {
  const ratio = opts.ratio === '16:9' ? '16:9' : '3:4';
  const lang = opts.lang === 'en' ? 'en' : 'zh';
  const isEn = lang === 'en';
  const sigVal = result?.metrics?.signalText || '38% → 92%';
  return {
    ratio,
    lang,
    masthead: 'POTETO PROMPT TRANSLATOR · /NO-PROSE',
    signalBadge: isEn ? `Signal ${sigVal}` : `信噪比 ${sigVal}`,
    title: isEn ? 'Plain Request → Engineer Spec' : '大白话需求 → 土豆姐思维工程指令',
    beforeLabel: isEn ? 'BEFORE · PLAIN REQUEST' : 'BEFORE · 原始大白话',
    diagnosisLabel: isEn ? 'DIAGNOSIS · ROUTING' : 'DIAGNOSIS · 路由诊断',
    afterLabel: `AFTER · @POTETO ${lang.toUpperCase()} SPEC`,
    moves: (result?.moves || []).slice(0, 2).map((m) => `${m.code} ${isEn ? m.en : m.zh}`),
    principles: (result?.principles || []).slice(0, 3).map((p) => p.en),
    footerLeft: 'Inspired by Lauren Tan (@poteto) · poteto/brainmaxxing',
    footerRight: isEn
      ? `${result?.domain?.en || 'Engineering'} · ${ratio}`
      : `${result?.domain?.zh || '工程'} · ${ratio}`,
  };
}

function drawBadge(ctx, x, y, text, colors) {
  ctx.font = `600 11px ${FONT_SANS}`;
  const tw = ctx.measureText(text).width;
  const w = tw + 18;
  const h = 24;
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = colors.fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 9, y + h / 2 + 0.5);
  return w;
}

/**
 * Render high-resolution 2x Retina comparison PNG card
 * @param {object} result Translation result object
 * @param {{ ratio?: '3:4' | '16:9', theme?: 'light' | 'dark', lang?: 'zh' | 'en' }} opts
 * @returns {{ dataUrl: string, width: number, height: number, filename: string }}
 */
export function renderShareCard(result, opts = {}) {
  const ratio = opts.ratio === '16:9' ? '16:9' : '3:4';
  const theme = opts.theme === 'dark' ? 'dark' : 'light';
  const lang = opts.lang === 'en' ? 'en' : 'zh';
  const spec = CARD_SPECS[ratio];
  const pal = PALETTES[theme];

  const canvas = document.createElement('canvas');
  canvas.width = spec.logicalW * spec.scale;
  canvas.height = spec.logicalH * spec.scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(spec.scale, spec.scale);

  const W = spec.logicalW;
  const H = spec.logicalH;

  // 1. Studio Warm Ambient Canvas
  ctx.fillStyle = pal.canvasBg;
  ctx.fillRect(0, 0, W, H);

  const g1 = ctx.createRadialGradient(W * 0.16, H * 0.12, 10, W * 0.16, H * 0.12, W * 0.65);
  g1.addColorStop(0, pal.orbA);
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W * 0.88, H * 0.86, 10, W * 0.88, H * 0.86, W * 0.6);
  g2.addColorStop(0, pal.orbB);
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  const copy = buildShareCardCopy(result, { ratio, lang });

  // 2. Outer Liquid Glass Island (R=28, innerPad=14 -> inner cards R=14)
  const padOut = 24;
  const outerRadius = 28;
  const innerPad = 14;
  const innerRadius = Math.max(0, outerRadius - innerPad);
  const ix = padOut;
  const iy = padOut;
  const iw = W - padOut * 2;
  const ih = H - padOut * 2;

  ctx.save();
  ctx.shadowColor = theme === 'dark' ? 'rgba(0,0,0,0.45)' : 'rgba(28,24,18,0.09)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRectPath(ctx, ix, iy, iw, ih, outerRadius);
  ctx.fillStyle = pal.islandBg;
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, ix, iy, iw, ih, outerRadius);
  ctx.strokeStyle = pal.islandBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  const cx = ix + innerPad;
  const cw = iw - innerPad * 2;
  let cy = iy + innerPad;

  // 3. Header Masthead
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.warm;
  ctx.font = `650 11px ${FONT_MONO}`;
  ctx.fillText(copy.masthead, cx, cy + 2);

  // Right-aligned Signal Pill
  const sigText = copy.signalBadge;
  ctx.font = `600 11px ${FONT_SANS}`;
  const sigW = ctx.measureText(sigText).width + 18;
  drawBadge(ctx, cx + cw - sigW, cy - 2, sigText, {
    bg: pal.sageSoft,
    border: pal.sageBorder,
    fg: pal.sage,
  });

  cy += 24;
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.text1;
  ctx.font = `700 ${ratio === '3:4' ? 21 : 20}px ${FONT_SANS}`;
  ctx.fillText(copy.title, cx, cy);
  cy += 34;

  // Hairline rule
  ctx.strokeStyle = pal.divider;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + cw, cy);
  ctx.stroke();
  cy += 14;

  const promptText = lang === 'en' ? result.prompts.en : result.prompts.zh;

  if (ratio === '3:4') {
    // Vertical Editorial Layout (Xiaohongshu 3:4)
    // BEFORE Card — allow up to 3 lines & size dynamically to avoid premature clipping
    ctx.font = `500 13.5px ${FONT_SANS}`;
    const bLines = wrapTextLines(ctx, result.input, cw - 28, 3);
    const beforeH = 34 + Math.max(1, bLines.length) * 21 + 14;
    roundRectPath(ctx, cx, cy, cw, beforeH, innerRadius);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = pal.text3;
    ctx.font = `650 10.5px ${FONT_MONO}`;
    ctx.fillText(copy.beforeLabel, cx + 14, cy + 12);

    ctx.fillStyle = pal.text2;
    ctx.font = `500 13.5px ${FONT_SANS}`;
    bLines.forEach((line, i) => {
      ctx.fillText(line, cx + 14, cy + 33 + i * 21);
    });
    cy += beforeH + 10;

    // AFTER Card
    const footerReserve = 110;
    const afterH = iy + ih - innerPad - footerReserve - cy;
    roundRectPath(ctx, cx, cy, cw, afterH, innerRadius);
    ctx.fillStyle = pal.cardAfterBg;
    ctx.fill();
    ctx.strokeStyle = pal.warmBorder;
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = pal.warm;
    ctx.font = `650 10.5px ${FONT_MONO}`;
    ctx.fillText(copy.afterLabel, cx + 14, cy + 11);

    ctx.fillStyle = pal.text1;
    ctx.font = `500 11.4px ${FONT_MONO}`;
    const lineStep = 16.5;
    const maxAfterLines = Math.max(10, Math.floor((afterH - 38) / lineStep));
    const aLines = wrapTextLines(ctx, promptText, cw - 28, maxAfterLines);
    aLines.forEach((line, i) => {
      ctx.fillText(line, cx + 14, cy + 30 + i * lineStep);
    });
    cy += afterH + 12;
  } else {
    // 16:9 Side-by-Side Comparison Layout
    const footerReserve = 88;
    const bodyH = iy + ih - innerPad - footerReserve - cy;
    const leftW = Math.round(cw * 0.36);
    const gap = 14;
    const rightW = cw - leftW - gap;

    // Left BEFORE + Diagnosis
    roundRectPath(ctx, cx, cy, leftW, bodyH, innerRadius);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.stroke();

    ctx.fillStyle = pal.text3;
    ctx.font = `650 10.5px ${FONT_MONO}`;
    ctx.fillText(copy.beforeLabel, cx + 14, cy + 14);

    ctx.fillStyle = pal.text1;
    ctx.font = `500 14.5px ${FONT_SANS}`;
    const bLines = wrapTextLines(ctx, result.input, leftW - 28, 5);
    bLines.forEach((line, i) => {
      ctx.fillText(line, cx + 14, cy + 36 + i * 22);
    });

    const diagY = Math.min(cy + 150, Math.max(cy + 112, cy + 36 + bLines.length * 22 + 18));
    ctx.strokeStyle = pal.divider;
    ctx.beginPath();
    ctx.moveTo(cx + 14, diagY);
    ctx.lineTo(cx + leftW - 14, diagY);
    ctx.stroke();

    ctx.fillStyle = pal.warm;
    ctx.font = `650 10.5px ${FONT_MONO}`;
    ctx.fillText(copy.diagnosisLabel, cx + 14, diagY + 12);

    ctx.fillStyle = pal.text2;
    ctx.font = `400 12px ${FONT_SANS}`;
    const diagText = lang === 'en' ? result.diagnosis.en : result.diagnosis.zh;
    const diagAvailH = cy + bodyH - 12 - (diagY + 32);
    const maxDiagLines = Math.max(4, Math.floor(diagAvailH / 18));
    const dLines = wrapTextLines(ctx, diagText, leftW - 28, maxDiagLines);
    dLines.forEach((line, i) => {
      ctx.fillText(line, cx + 14, diagY + 32 + i * 18);
    });

    // Right AFTER Prompt
    const rx = cx + leftW + gap;
    roundRectPath(ctx, rx, cy, rightW, bodyH, innerRadius);
    ctx.fillStyle = pal.cardAfterBg;
    ctx.fill();
    ctx.strokeStyle = pal.warmBorder;
    ctx.stroke();

    ctx.fillStyle = pal.warm;
    ctx.font = `650 10.5px ${FONT_MONO}`;
    ctx.fillText(copy.afterLabel, rx + 14, cy + 14);

    ctx.fillStyle = pal.text1;
    ctx.font = `500 11.4px ${FONT_MONO}`;
    const lineStep = 16.5;
    const maxLines = Math.max(10, Math.floor((bodyH - 44) / lineStep));
    const aLines = wrapTextLines(ctx, promptText, rightW - 28, maxLines);
    aLines.forEach((line, i) => {
      ctx.fillText(line, rx + 14, cy + 34 + i * lineStep);
    });

    cy += bodyH + 14;
  }

  // 4. Matched Principles Capsules Row
  let bx = cx;
  let by = cy;
  const maxRight = cx + cw;
  const tags = [
    ...copy.moves.map((text) => ({
      text,
      bg: pal.warmSoft,
      border: pal.warmBorder,
      fg: pal.warm,
    })),
    ...copy.principles.map((text) => ({
      text,
      bg: pal.cardBg,
      border: pal.cardBorder,
      fg: pal.text2,
    })),
  ];

  for (const tag of tags) {
    ctx.font = `600 11px ${FONT_SANS}`;
    const estW = ctx.measureText(tag.text).width + 18;
    if (bx + estW > maxRight) {
      bx = cx;
      by += 30;
    }
    if (by > iy + ih - innerPad - 34) break;
    const drawnW = drawBadge(ctx, bx, by, tag.text, tag);
    bx += drawnW + 6;
  }

  // 5. Attribution Footer
  const footY = iy + ih - innerPad - 14;
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = pal.text3;
  ctx.font = `500 10.5px ${FONT_MONO}`;
  ctx.fillText(copy.footerLeft, cx, footY + 12);

  const rightMark = copy.footerRight;
  const rmW = ctx.measureText(rightMark).width;
  ctx.fillText(rightMark, cx + cw - rmW, footY + 12);

  const dataUrl = canvas.toDataURL('image/png');
  const slug = ratio === '3:4' ? 'xhs-3x4' : 'deck-16x9';
  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height,
    filename: `poteto-prompt-${slug}-${theme}.png`,
  };
}

export function downloadShareCard(card) {
  if (!card || !card.dataUrl) return;
  const a = document.createElement('a');
  a.href = card.dataUrl;
  a.download = card.filename || 'poteto-prompt-card.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
