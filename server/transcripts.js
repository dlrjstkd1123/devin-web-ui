// Claude Code / Codex 가 저장해 둔 대화 파일을 읽어 워크스페이스별로 보여준다 (읽기 전용)
//   Claude: ~/.claude/projects/<폴더>/<id>.jsonl      Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE = path.join(os.homedir(), '.claude', 'projects');
const CODEX = path.join(os.homedir(), '.codex', 'sessions');
const HEAD = 2 * 1024 * 1024; // 첫 질문은 긴 안내문 뒤에 있어 앞 2MB 까지 본다
const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

function readPart(file, from, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, from);
    return buf.toString('utf8', 0, n);
  } finally { fs.closeSync(fd); }
}
const lines = (text) => text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

// 사용자가 직접 친 말만 (시스템이 끼워 넣은 <...> 블록은 제외)
function plain(text) {
  const t = String(text || '').trim();
  return t && !t.startsWith('<') ? t : '';
}
function claudeText(content) {
  if (typeof content === 'string') return content;
  return (content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
}
function codexText(content) {
  return (content || []).map((c) => c.text || '').join('\n');
}

function claudeList(folders) {
  const out = [];
  if (!fs.existsSync(CLAUDE)) return out;
  const want = new Set(folders.map(norm));
  for (const dir of fs.readdirSync(CLAUDE)) {
    const full = path.join(CLAUDE, dir);
    let files;
    try { files = fs.readdirSync(full).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(full, f);
      const stat = fs.statSync(file);
      const cwd = lines(readPart(file, 0, 65536)).find((x) => x.cwd)?.cwd;
      if (!cwd || !want.has(norm(cwd))) continue;
      const head = lines(readPart(file, 0, HEAD)); // 첫 질문까지 (앞부분이 길 수 있다)
      const first = head.find((x) => x.type === 'user' && x.message && plain(claudeText(x.message.content)));
      if (!first) continue; // 말을 주고받지 않은 대화
      const tailFrom = Math.max(0, stat.size - 262144);
      const tail = lines(readPart(file, tailFrom, stat.size - tailFrom));
      const title = [...tail].reverse().find((x) => x.type === 'ai-title')?.aiTitle || plain(claudeText(first.message.content)).slice(0, 60);
      out.push({ agent: 'claude', id: f.slice(0, -6), title, cwd, updatedAt: stat.mtime.toISOString(), createdAt: stat.birthtime.toISOString() });
    }
  }
  return out;
}

function codexFiles(dir, acc = []) {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of list) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) codexFiles(full, acc);
    else if (e.name.endsWith('.jsonl')) acc.push(full);
  }
  return acc;
}
function codexList(folders) {
  const out = [];
  const want = new Set(folders.map(norm));
  for (const file of codexFiles(CODEX)) {
    const meta = lines(readPart(file, 0, 65536)).find((x) => x.type === 'session_meta')?.payload;
    if (!meta || !want.has(norm(meta.cwd))) continue;
    const head = lines(readPart(file, 0, HEAD));
    const first = head.find((x) => x.type === 'response_item' && x.payload?.type === 'message' && x.payload.role === 'user' && plain(codexText(x.payload.content)));
    if (!first) continue;
    const stat = fs.statSync(file);
    FILES.set(meta.id, file);
    out.push({ agent: 'codex', id: meta.id, title: plain(codexText(first.payload.content)).slice(0, 60), cwd: meta.cwd, updatedAt: stat.mtime.toISOString(), createdAt: stat.birthtime.toISOString() });
  }
  return out;
}

// Codex 대화에서 사용자가 보낸 말들(앞 30자). 터미널 화면과 맞춰 어떤 대화인지 알아내는 데 쓴다
const FILES = new Map(); // 대화 번호 -> 파일
const said = new Map(); // 파일:수정시각:크기 -> 말들
function userMessages(id) {
  const file = FILES.get(id);
  if (!file) return [];
  let stat;
  try { stat = fs.statSync(file); } catch { return []; }
  const key = `${file}:${stat.mtimeMs}:${stat.size}`;
  if (said.has(key)) return said.get(key);
  const list = [];
  if (stat.size < 50 * 1024 * 1024) {
    for (const x of lines(fs.readFileSync(file, 'utf8'))) {
      if (x.type !== 'response_item' || x.payload?.type !== 'message' || x.payload.role !== 'user') continue;
      const text = plain(codexText(x.payload.content));
      if (text) list.push(text.replace(/\s+/g, ' ').slice(0, 30));
    }
  }
  said.set(key, list);
  return list;
}

const cache = new Map(); // 바뀌지 않은 파일은 다시 읽지 않도록 목록을 잠깐 기억
function listTranscripts(folders) {
  const key = folders.map(norm).join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 1500) return hit.list;
  const list = [...claudeList(folders), ...codexList(folders)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  cache.set(key, { at: Date.now(), list });
  return list;
}

// 대화 하나의 말들: [{ role: 'user' | 'assistant', text }]
function readTranscript(agent, id) {
  if (!/^[\w-]+$/.test(String(id))) throw new Error('잘못된 대화 번호입니다.');
  let file;
  if (agent === 'claude') {
    for (const dir of fs.existsSync(CLAUDE) ? fs.readdirSync(CLAUDE) : []) {
      const f = path.join(CLAUDE, dir, id + '.jsonl');
      if (fs.existsSync(f)) { file = f; break; }
    }
  } else if (agent === 'codex') {
    file = codexFiles(CODEX).find((f) => f.endsWith(id + '.jsonl'));
  }
  if (!file) throw new Error('대화 파일을 찾지 못했습니다.');
  if (fs.statSync(file).size > 200 * 1024 * 1024) throw new Error('대화가 너무 커서 열 수 없습니다.');
  const messages = [];
  for (const x of lines(fs.readFileSync(file, 'utf8'))) {
    if (agent === 'claude' && (x.type === 'user' || x.type === 'assistant') && !x.isSidechain && x.message) {
      const text = claudeText(x.message.content).trim();
      if (!text || (x.type === 'user' && !plain(text))) continue;
      messages.push({ role: x.type, text: text.slice(0, 20000) });
    } else if (agent === 'codex' && x.type === 'response_item' && x.payload?.type === 'message' && ['user', 'assistant'].includes(x.payload.role)) {
      const text = codexText(x.payload.content).trim();
      if (!text || (x.payload.role === 'user' && !plain(text))) continue;
      messages.push({ role: x.payload.role, text: text.slice(0, 20000) });
    }
  }
  return messages;
}

module.exports = { userMessages, listTranscripts, readTranscript };
