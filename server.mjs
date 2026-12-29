#!/usr/bin/env node
/**
 * Poteto Prompt Translator — Zero-Dependency Local Server + Local Agent CLI Bridge
 * - Automatically connects to your authenticated local Agent CLI (agy / codex / claude)
 * - ZERO API Key configuration needed!
 * Usage: node server.mjs [--port 5392] [--host 127.0.0.1]
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
    list.push({ id: 'agy', name: 'Antigravity (agy)', bin: agyBin });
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

function extractJsonObject(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildAgentPrompt(payload) {
  const input = String(payload.input || '').trim().slice(0, 4000);
  const domain = String(payload.domain || '自动识别');
  const depth = payload.depth === 'deep' ? 'deep' : 'concise';
  const moves = Array.isArray(payload.routedMoves) ? payload.routedMoves.join(' / ') : '';
  const principles = Array.isArray(payload.routedPrinciples) ? payload.routedPrinciples.join('; ') : '';

  return [
    'You are Poteto Prompt Translator, embodying Lauren Tan (@poteto) engineering methodology (/no-prose, Reframe, In Your Own Words, Be Empirical / Prove It Works, Reverse Interview, Delusional Goal, Subtract Before You Add, and the 16 brainmaxxing principles).',
    'Your task: translate the user plain-language request into an ultra-crisp, directly copy-pasteable engineer/designer prompt in BOTH Chinese and English.',
    'STRICT RULES:',
    '- Zero fluff, zero cheerleading, zero emojis, zero generic filler.',
    '- Replace vague adjectives (e.g. 高级/丝滑/好看/优化一下) with concrete domain terms, parameters, constraints, or real open-source references.',
    '- Include a short "Before acting" alignment rule (In Your Own Words or 3 high-leverage expert questions) AND concrete empirical verification (Prove It Works / What Usually Lies).',
    depth === 'deep'
      ? '- Depth: DEEP (include explicit Non-goals, concrete step boundaries, and failure-mode checks, still crisp and dense).'
      : '- Depth: CONCISE (4 short punchy sections, ultra high signal-to-noise ratio).',
    '- Do NOT call any tools, read files, or run commands.',
    '- Output ONLY a single valid JSON object with these EXACT keys (no markdown fences, no prose outside JSON):',
    '{"diagnosisZh":"1-2句中文犀利诊断大白话卡点与命中思路","diagnosisEn":"1-2 sentence sharp English diagnosis","promptZh":"可直接复制发送给AI的中文精炼专业指令（支持\\n换行）","promptEn":"Crisp English engineer-grade prompt (use \\n for newlines)","anchors":[{"raw":"原大白话模糊词","zh":"中文专业术语替换","en":"English term anchor"}],"verificationZh":[{"lie":"AI常见口头糊弄点","check":"可客观验证的实证动作"}],"verificationEn":[{"lie":"What usually lies","check":"Empirical proof action"}]}',
    '',
    `Domain hint: ${domain}`,
    moves ? `Suggested @poteto moves: ${moves}` : '',
    principles ? `Suggested @poteto principles: ${principles}` : '',
    `User plain request: ${input}`,
  ].filter(Boolean).join('\n');
}

function runLocalAgent(agent, prompt, { timeoutMs = 45000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const tmpDir = os.tmpdir();
    const outFile = path.join(tmpDir, `poteto_tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.txt`);
    let args;
    let stdinPayload = '';

    if (agent.id === 'agy') {
      args = [
        '--output-format', 'text',
        '--effort', 'low',
        '--disable-slash-commands',
        '--sandbox',
        '--settings', JSON.stringify({
          permissions: {
            deny: ['command(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'],
          },
        }),
        '-p', prompt,
      ];
    } else if (agent.id === 'claude') {
      args = ['-p', '--output-format', 'text', '--tools', '', '--no-session-persistence'];
      stdinPayload = `${prompt}\n`;
    } else {
      args = [
        'exec',
        '--skip-git-repo-check',
        '--ephemeral',
        '-s', 'read-only',
        '-c', 'model_reasoning_effort="low"',
        '-c', 'mcp_servers={}',
        '-o', outFile,
        '-',
      ];
      stdinPayload = `${prompt}\n`;
    }

    const child = execFile(
      agent.bin,
      args,
      { cwd: tmpDir, timeout: timeoutMs, signal, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        let raw = '';
        if (agent.id === 'codex' && fsSync.existsSync(outFile)) {
          try { raw = fsSync.readFileSync(outFile, 'utf-8').trim(); } catch { /* ignore */ }
          try { fsSync.unlinkSync(outFile); } catch { /* ignore */ }
        }
        if (!raw) raw = String(stdout || '').trim();

        if (err && !raw) {
          if (err.name === 'AbortError') return reject(new Error('已取消本次翻译'));
          const detail = String(stderr || err.message || '').trim().slice(0, 180);
          return reject(new Error(err.killed ? `本机 ${agent.name} 响应超时` : `本机 ${agent.name} 执行失败: ${detail}`));
        }
        if (/You[’']ve hit your usage limit|usage limit/i.test(raw)) {
          return reject(new Error(`${agent.name} 当前额度已达上限`));
        }
        const parsed = extractJsonObject(raw);
        if (!parsed || (!parsed.promptZh && !parsed.promptEn)) {
          return reject(new Error(`${agent.name} 返回格式解析失败`));
        }
        resolve(parsed);
      }
    );

    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(stdinPayload);
    }
  });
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

export function createStaticServer(rootDir = __dirname, { agentRunner = runLocalAgent, agentDetector = detectLocalAgents } = {}) {
  const resolvedRoot = path.resolve(rootDir);

  return http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const rawUrl = req.url || '/';
      const pathname = decodeURIComponent(rawUrl.split('?')[0]);
      if (pathname.includes('\0')) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      // API 1: Local Agent Health & Capability Probe
      if (pathname === '/api/agent-status' && method === 'GET') {
        const agents = agentDetector();
        sendJson(res, 200, {
          ok: true,
          available: agents.length > 0,
          activeAgent: agents[0] ? { id: agents[0].id, name: agents[0].name } : null,
          agents: agents.map(({ id, name }) => ({ id, name })),
        });
        return;
      }

      // API 2: Local Agent Real Translation (Zero API Key!)
      if (pathname === '/api/translate' && method === 'POST') {
        let payload;
        try {
          payload = await readJsonBody(req);
        } catch (err) {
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
          sendJson(res, 503, { ok: false, error: '未检测到本机已安装的 Agent CLI（agy / claude / codex）' });
          return;
        }

        const controller = new AbortController();
        const onClose = () => {
          if (!res.writableEnded) controller.abort();
        };
        res.on('close', onClose);

        const prompt = buildAgentPrompt(payload);
        const errors = [];
        for (const agent of agents) {
          const startedAt = Date.now();
          try {
            const data = await agentRunner(agent, prompt, { timeoutMs: 45000, signal: controller.signal });
            res.off('close', onClose);
            if (res.writableEnded) return;
            sendJson(res, 200, {
              ok: true,
              agent: { id: agent.id, name: agent.name },
              elapsedMs: Date.now() - startedAt,
              data,
            });
            return;
          } catch (err) {
            if (controller.signal.aborted) return;
            errors.push(`${agent.name}: ${err.message}`);
          }
        }
        res.off('close', onClose);
        if (!res.writableEnded) {
          sendJson(res, 502, { ok: false, error: errors.join('；') || '本机 Agent 暂不可用' });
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

      // Strict path-traversal boundary check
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
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(body);
      }
    } catch {
      if (!res.writableEnded) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
    }
  });
}

function parseCliArgs(argv) {
  let port = Number(process.env.PORT) || 5392;
  let host = process.env.HOST || '127.0.0.1';

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        port = parsed;
      }
      i++;
    } else if (argv[i].startsWith('--port=')) {
      const parsed = Number(argv[i].slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        port = parsed;
      }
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
  const server = createStaticServer(__dirname);
  server.listen(port, host, () => {
    console.log(
      `Poteto Prompt Translator running at http://${host}:${port}/ (Local Agent: ${agents[0]?.name || 'offline-only'})`
    );
  });
}
