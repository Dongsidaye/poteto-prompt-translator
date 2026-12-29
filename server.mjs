#!/usr/bin/env node
/**
 * Poteto Prompt Translator — Zero-Dependency Local Server + Warm Persistent Agent Bridge
 * - Pre-warms a persistent `agy --model gemini-helium-low --input-format stream-json --output-format stream-json`
 *   worker in an empty temp dir with all tools denied (zero cold boot, zero tool overhead, ~5s live SSE streaming!)
 * - In-memory LRU cache makes repeated translations return in < 2ms
 * - ZERO API Key configuration needed!
 * Usage: node server.mjs [--port 5392] [--host 127.0.0.1]
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FAST_AGY_MODEL = process.env.POTETO_AGY_MODEL || 'gemini-helium-low';
const MAX_WARM_TURNS = 12;
const CACHE_LIMIT = 80;

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
});

function commandExists(cmd) {
  const probe = process.platform === 'win32'
    ? spawnSync('where.exe', [cmd], { encoding: 'utf-8', windowsHide: true })
    : spawnSync('which', [cmd], { encoding: 'utf-8' });
  if (probe.status !== 0 || !probe.stdout) return null;
  const lines = probe.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return lines.find((l) => /\.(exe|cmd|bat)$/i.test(l)) || lines[0] || null;
}

export function detectLocalAgents() {
  const home = os.homedir();
  const list = [];

  let agyBin = commandExists('agy');
  if (!agyBin) {
    const localAgy = path.join(home, '.local', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy');
    if (fsSync.existsSync(localAgy)) agyBin = localAgy;
  }
  if (agyBin) {
    list.push({ id: 'agy', name: `Antigravity (${FAST_AGY_MODEL})`, bin: agyBin });
  }

  let claudeBin = commandExists('claude');
  if (!claudeBin) {
    const localClaude = path.join(home, '.local', 'bin', 'claude');
    if (fsSync.existsSync(localClaude)) claudeBin = localClaude;
  }
  if (claudeBin) {
    list.push({ id: 'claude', name: 'Claude Code', bin: claudeBin });
  }

  const codexBin = commandExists('codex');
  if (codexBin) {
    list.push({ id: 'codex', name: 'Codex CLI', bin: codexBin });
  }

  return list;
}

function buildStreamPrompt(payload) {
  const input = String(payload.input || '').trim().slice(0, 3000);
  const lang = payload.lang === 'en' ? 'en' : 'zh';
  const depth = payload.depth === 'deep' ? 'deep' : 'concise';
  const domain = String(payload.domain || '');
  const moves = Array.isArray(payload.routedMoves) ? payload.routedMoves.join('、') : '';
  const principles = Array.isArray(payload.routedPrinciples) ? payload.routedPrinciples.join('、') : '';
  const presetHint = String(payload.presetHint || '').trim();

  if (lang === 'en') {
    return [
      'Do NOT call any tools or read any files.',
      'You are rewriting a user\'s vague plain request into an authentic Lauren Tan (@poteto / pstack) prompt.',
      'Follow pstack\'s ACTUAL prompt philosophy (02-poteto-mode.md + /reframe + /sharpen + Prove It Works):',
      '- Include ONLY the 5 things that belong in a real @poteto prompt (tight, direct, zero ceremony):',
      '  1. Goal (reframed with exact domain terms of art — replace vague adjectives like "better/cleaner/faster" with real named concepts/patterns).',
      '  2. Done check (an objective pass/fail condition — never "make it better").',
      '  3. Proof to show (the exact real output, before/after number, screenshot/video, or failing->passing test you want back — never "build log").',
      '  4. Real constraints (e.g. "restate in your own words before changing any code", "repro first", "prototype 2–3 options behind a switcher and send screenshots", "delete legacy path in same wave").',
      '  5. Leave out micromanaging "the how" and leave subjective product choices open to the user.',
      '- Anti-slop: NO generic buzzwords, NO empty filler, NO preaching, NO markdown code fences, NO emojis. Write like a sharp staff engineer sending one direct message to an agent.',
      depth === 'deep'
        ? '- Length: ~120–180 words, crisp and specific to the user\'s exact scenario.'
        : '- Length: ~60–110 words, ultra-sharp and directly pasteable.',
      domain ? `Domain context: ${domain}` : '',
      moves ? `Relevant @poteto moves: ${moves}` : '',
      principles ? `Relevant brainmaxxing principles: ${principles}` : '',
      presetHint ? `Must incorporate this @poteto move: ${presetHint}` : '',
      `User plain request: ${input}`,
    ].filter(Boolean).join('\n');
  }

  return [
    '禁止调用任何工具、禁止读取任何文件。',
    '你是真正懂 Lauren Tan（@poteto / pstack）一线实战写法的提示词翻译器。你的任务不是把大白话改写成“看起来很专业的空话八股文”，而是按她 pstack 的真实 5 要素（02-poteto-mode.md + /reframe + /sharpen + Prove It Works）把用户这句具体需求翻译成**直接发给 AI 就能精准命中要害**的一段实战指令：',
    '必须落位以下 5 个真实支点（紧扣用户原话里的具体对象，严禁套用万金油废话）：',
    '1. 精准目标（/reframe）：把用户原话里的模糊词替换成该场景下真正能改变实现方式的专业概念/具体做法，绝不替用户瞎编无关功能；',
    '2. 可判定完成线（Done Check）：给出非黑即白的 pass/fail 验收条件（绝不写“更丝滑/更高级/更清晰”这种废话）；',
    '3. 指定真证据（Prove It Works / Be Empirical）：明确要求 AI 交什么可观测产物（例如：2~3 个可切换原型的实机截图、改前/改后的真实毫秒耗时对比、复现脚本先红后绿输出），拒绝口头宣称或编译通过；',
    '4. 真实硬约束（按场景只选最致命的 1~2 条）：如“改代码前先用自己的话复述目标与隐含假设”、“先稳定复现再修（repro first）”、“先删冗余/旧兼容再动手”、“先做 2~3 个原型截图对比再拍板”；',
    '5. 严守 /sharpen 边界：不替 AI 瞎定死具体像素或实现细节（leave the how open），把真正该由人拍板的偏好留给用户决定。',
    '风格铁律：说人话、直接给最终可复制的实战指令正文（不要开场白、不要标题党、不要空洞术语堆砌、不要代码块、不要 Emoji）。',
    depth === 'deep'
      ? '篇幅：180~260 字，自然分段，每句话都能直接改变 AI 的执行动作。'
      : '篇幅：90~150 字，极简锋利，像顶尖工程师直接敲进对话框的一段话。',
    domain ? `场景参考：${domain}` : '',
    moves ? `建议融入招式：${moves}` : '',
    principles ? `关联一手原则：${principles}` : '',
    presetHint ? `重点融入招式：${presetHint}` : '',
    `用户大白话：${input}`,
  ].filter(Boolean).join('\n');
}

/**
 * Warm Persistent `agy` Stream-JSON Worker
 * Pays the ~3.7s CLI startup cost ONCE at server boot instead of on every click!
 */
class WarmAgyWorker {
  constructor(bin) {
    this.bin = bin;
    this.proc = null;
    this.rl = null;
    this.cwd = null;
    this.ready = false;
    this.readyPromise = null;
    this.turns = 0;
    this.activeTurn = null;
    this.queue = Promise.resolve();
  }

  ensureStarted() {
    if (this.proc && !this.proc.killed && this.readyPromise) {
      return this.readyPromise;
    }
    this.stop();
    this.cwd = fsSync.mkdtempSync(path.join(os.tmpdir(), 'poteto-agy-warm-'));
    this.turns = 0;
    this.ready = false;

    const proc = spawn(
      this.bin,
      [
        '--model', FAST_AGY_MODEL,
        '--input-format', 'stream-json',
        '--output-format', 'stream-json',
        '--disable-slash-commands',
        '--sandbox',
        '--settings', JSON.stringify({ permissions: { deny: ['*'] } }),
      ],
      { cwd: this.cwd, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    this.proc = proc;

    let resolveInit;
    let rejectInit;
    this.readyPromise = new Promise((res, rej) => {
      resolveInit = res;
      rejectInit = rej;
    });

    const initTimer = setTimeout(() => {
      if (!this.ready) rejectInit(new Error('本机 agy 预热超时'));
    }, 15000);

    this.rl = readline.createInterface({ input: proc.stdout });
    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let ev;
      try { ev = JSON.parse(trimmed); } catch { return; }

      if (ev.event === 'init' && !this.ready) {
        this.ready = true;
        clearTimeout(initTimer);
        resolveInit(true);
        return;
      }

      const turn = this.activeTurn;
      if (!turn) return;

      const su = ev.step_update;
      if (su?.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta) {
        turn.text += su.text_delta;
        turn.onDelta?.(su.text_delta, turn.text);
      }

      if (ev.event === 'result') {
        const res = ev.result || {};
        this.activeTurn = null;
        clearTimeout(turn.timer);
        if (res.status === 'ERROR') {
          turn.reject(new Error(res.error || '本机 Agent 执行异常'));
        } else {
          const final = (turn.text || res.response || '').trim();
          turn.resolve(final);
        }
        this.turns += 1;
        if (this.turns >= MAX_WARM_TURNS) {
          setTimeout(() => {
            if (!this.activeTurn) {
              this.stop();
              this.ensureStarted().catch(() => {});
            }
          }, 50);
        }
      }
    });

    proc.on('exit', () => {
      clearTimeout(initTimer);
      if (!this.ready) rejectInit(new Error('本机 agy 进程意外退出'));
      if (this.activeTurn) {
        const t = this.activeTurn;
        this.activeTurn = null;
        clearTimeout(t.timer);
        t.reject(new Error('本机 agy 连接中断'));
      }
      this.proc = null;
      this.ready = false;
      this.readyPromise = null;
    });

    proc.stdin.on('error', () => {});
    return this.readyPromise;
  }

  runTurn(prompt, { onDelta, timeoutMs = 28000, signal } = {}) {
    const job = this.queue.then(async () => {
      if (signal?.aborted) throw new Error('已取消本次翻译');
      await this.ensureStarted();
      if (signal?.aborted) throw new Error('已取消本次翻译');

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (this.activeTurn?.reject === reject) {
            this.activeTurn = null;
            this.stop();
            reject(new Error('本机 Agent 响应超时'));
          }
        }, timeoutMs);

        const onAbort = () => {
          if (this.activeTurn?.reject === reject) {
            this.activeTurn = null;
            clearTimeout(timer);
            // Restart clean worker in background so next request stays fast
            this.stop();
            this.ensureStarted().catch(() => {});
            reject(Object.assign(new Error('已取消本次翻译'), { name: 'AbortError' }));
          }
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        this.activeTurn = {
          text: '',
          onDelta,
          timer,
          resolve: (val) => {
            signal?.removeEventListener('abort', onAbort);
            resolve(val);
          },
          reject: (err) => {
            signal?.removeEventListener('abort', onAbort);
            reject(err);
          },
        };

        const msg = JSON.stringify({ event: 'user', message: { role: 'user', content: prompt } });
        this.proc.stdin.write(`${msg}\n`);
      });
    });

    this.queue = job.catch(() => {});
    return job;
  }

  stop() {
    try { this.rl?.close(); } catch { /* ignore */ }
    this.rl = null;
    if (this.proc && !this.proc.killed) {
      try { this.proc.kill('SIGKILL'); } catch { /* ignore */ }
    }
    this.proc = null;
    this.ready = false;
    this.readyPromise = null;
    if (this.cwd) {
      try { fsSync.rmSync(this.cwd, { recursive: true, force: true }); } catch { /* ignore */ }
      this.cwd = null;
    }
  }
}

function readJsonBody(req, maxBytes = 32768) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload Too Large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

function sendSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createStaticServer(
  rootDir = __dirname,
  { agentRunner = null, agentDetector = detectLocalAgents, warmStart = false } = {}
) {
  const resolvedRoot = path.resolve(rootDir);
  const cache = new Map();
  let warmWorker = null;

  const getWarmWorker = () => {
    const agents = agentDetector();
    const agy = agents.find((a) => a.id === 'agy');
    if (!agy) return null;
    if (!warmWorker) warmWorker = new WarmAgyWorker(agy.bin);
    return warmWorker;
  };

  if (warmStart && !agentRunner) {
    const w = getWarmWorker();
    w?.ensureStarted().catch(() => {});
  }

  const cacheKeyFor = (payload) =>
    JSON.stringify([
      String(payload.input || '').trim(),
      payload.lang === 'en' ? 'en' : 'zh',
      payload.depth === 'deep' ? 'deep' : 'concise',
      String(payload.domain || ''),
      String(payload.presetHint || ''),
      Array.isArray(payload.pinnedPrinciples) ? payload.pinnedPrinciples.join(',') : '',
    ]);

  const setCache = (k, v) => {
    if (cache.has(k)) cache.delete(k);
    cache.set(k, v);
    if (cache.size > CACHE_LIMIT) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const rawUrl = req.url || '/';
      const pathname = decodeURIComponent(rawUrl.split('?')[0]);
      if (pathname.includes('\0')) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      // API 1: Local Agent Status (including warm status)
      if (pathname === '/api/agent-status' && method === 'GET') {
        const agents = agentDetector();
        sendJson(res, 200, {
          ok: true,
          available: agents.length > 0,
          warmed: Boolean(warmWorker?.ready),
          model: FAST_AGY_MODEL,
          activeAgent: agents[0] ? { id: agents[0].id, name: agents[0].name } : null,
          agents: agents.map(({ id, name }) => ({ id, name })),
        });
        return;
      }

      // API 2: Live SSE Streaming Translation via Warm Persistent Local Agent
      if (pathname === '/api/translate-stream' && method === 'POST') {
        let payload;
        try { payload = await readJsonBody(req); } catch (err) {
          sendJson(res, 400, { ok: false, error: err.message });
          return;
        }
        const input = String(payload?.input || '').trim();
        if (!input) {
          sendJson(res, 400, { ok: false, error: '请输入需要翻译的大白话' });
          return;
        }

        const agents = agentDetector();
        if (!agents.length) {
          sendJson(res, 503, { ok: false, error: '未检测到本机 Agent CLI' });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-store',
          Connection: 'keep-alive',
        });

        const key = cacheKeyFor(payload);
        if (cache.has(key)) {
          const cachedText = cache.get(key);
          sendSse(res, 'delta', { text: cachedText });
          sendSse(res, 'done', {
            prompt: cachedText,
            elapsedMs: 1,
            cached: true,
            agent: { id: agents[0].id, name: agents[0].name },
          });
          res.end();
          return;
        }

        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) controller.abort();
        });

        const startedAt = Date.now();
        const prompt = buildStreamPrompt(payload);

        try {
          let finalPrompt = '';
          if (agentRunner) {
            const out = await agentRunner(agents[0], prompt, { signal: controller.signal });
            finalPrompt = typeof out === 'string'
              ? out
              : String(payload.lang === 'en' ? (out.promptEn || out.promptZh) : (out.promptZh || out.promptEn));
            sendSse(res, 'delta', { text: finalPrompt });
          } else {
            const worker = getWarmWorker();
            if (!worker) throw new Error('未检测到本机 agy CLI');
            finalPrompt = await worker.runTurn(prompt, {
              signal: controller.signal,
              onDelta: (delta) => sendSse(res, 'delta', { text: delta }),
            });
          }

          const cleaned = finalPrompt.trim().replace(/^```[a-z]*\s*/i, '').replace(/```$/i, '').trim();
          if (!cleaned) throw new Error('本机 Agent 返回为空');
          setCache(key, cleaned);

          sendSse(res, 'done', {
            prompt: cleaned,
            elapsedMs: Date.now() - startedAt,
            cached: false,
            agent: { id: agents[0].id, name: agents[0].name },
          });
        } catch (err) {
          if (!controller.signal.aborted) {
            sendSse(res, 'error', { error: err?.message || '本机 Agent 翻译失败' });
          }
        } finally {
          if (!res.writableEnded) res.end();
        }
        return;
      }

      // API 3: Non-streaming JSON endpoint (compatible with unit tests & CLI callers)
      if (pathname === '/api/translate' && method === 'POST') {
        let payload;
        try { payload = await readJsonBody(req); } catch (err) {
          sendJson(res, 400, { ok: false, error: err.message });
          return;
        }
        const input = String(payload?.input || '').trim();
        if (!input) {
          sendJson(res, 400, { ok: false, error: '请输入需要翻译的大白话内容' });
          return;
        }
        const agents = agentDetector();
        if (!agents.length) {
          sendJson(res, 503, { ok: false, error: '未检测到本机已安装的 Agent CLI' });
          return;
        }

        const startedAt = Date.now();
        const prompt = buildStreamPrompt(payload);
        try {
          let data;
          if (agentRunner) {
            data = await agentRunner(agents[0], prompt, {});
          } else {
            const worker = getWarmWorker();
            const text = await worker.runTurn(prompt, {});
            const cleaned = text.trim();
            data = payload.lang === 'en' ? { promptEn: cleaned } : { promptZh: cleaned };
          }
          sendJson(res, 200, {
            ok: true,
            agent: { id: agents[0].id, name: agents[0].name },
            elapsedMs: Date.now() - startedAt,
            data,
          });
        } catch (err) {
          sendJson(res, 502, { ok: false, error: err?.message || '本机 Agent 暂不可用' });
        }
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const filePath = path.resolve(resolvedRoot, relPath);

      if (filePath !== resolvedRoot && !filePath.startsWith(resolvedRoot + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const stat = await fs.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const body = await fs.readFile(filePath);

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') res.end();
      else res.end(body);
    } catch {
      if (!res.writableEnded) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
    }
  });

  server.on('close', () => {
    warmWorker?.stop();
  });

  return server;
}

function parseCliArgs(argv) {
  let port = Number(process.env.PORT) || 5392;
  let host = process.env.HOST || '127.0.0.1';

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) port = parsed;
      i++;
    } else if (argv[i].startsWith('--port=')) {
      const parsed = Number(argv[i].slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) port = parsed;
    } else if (argv[i] === '--host' && argv[i + 1]) {
      host = argv[i + 1];
      i++;
    }
  }
  return { port, host };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const { port, host } = parseCliArgs(process.argv.slice(2));
  const agents = detectLocalAgents();
  const server = createStaticServer(__dirname, { warmStart: true });
  server.listen(port, host, () => {
    console.log(
      `Poteto Prompt Translator running at http://${host}:${port}/ (Warm Agent: ${agents[0]?.name || 'offline-only'})`
    );
  });
}
