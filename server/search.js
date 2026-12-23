// 통합 검색 (Shift Shift: 클래스·파일·심볼·엔드포인트·텍스트), 파일 안 글자 찾기 (Ctrl+Shift+F)
const fs = require('fs');
const path = require('path');
const { allWorkspaces } = require('./workspaces');

const SKIP_DIRS = new Set(['.git', 'node_modules', '.idea', '.gradle', '.vscode', 'target', 'dist', 'build', 'out', '__pycache__', '.venv', 'venv', '.next', '.nuxt', 'coverage']);
const BINARY = /\.(png|jpe?g|gif|webp|bmp|ico|pdf|zip|jar|war|class|exe|dll|so|xlsx?|docx?|pptx?|hwp|mp[34]|avi|mov|woff2?|ttf|eot|lock|min\.js|map)$/i;
const JAVA = new Set(['.java', '.kt']);
const JS = new Set(['.js', '.jsx', '.ts', '.tsx', '.vue', '.mjs']);
const MAX_FILES = 200000;

function workspaceOf(id) {
  const workspace = allWorkspaces().find((w) => w.id.toLowerCase() === String(id).toLowerCase());
  if (!workspace) throw new Error('워크스페이스를 찾을 수 없습니다.');
  return workspace;
}
const foldersOf = (id) => workspaceOf(id).folders;

// 파일 목록은 잠깐 기억해 둔다. all: 빌드 폴더·node_modules 같은 프로젝트 밖의 것도 포함
const cache = new Map();
function filesOf(id, all = false) {
  const key = id + (all ? '|all' : '');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15000) return hit.list;
  const list = [];
  const walk = (dir, root) => {
    if (list.length >= MAX_FILES) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) { if (all ? e.name !== '.git' : !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), root); }
      else if (e.isFile()) list.push({ name: e.name, path: path.join(dir, e.name), dir: path.relative(root, dir).replace(/\\/g, '/'), root: path.basename(root) });
    }
  };
  for (const folder of foldersOf(id)) walk(folder, folder);
  cache.set(key, { at: Date.now(), list });
  return list;
}

// ---------- 소스 읽어서 클래스·메서드·엔드포인트 뽑기 ----------
const parsed = new Map(); // 경로 -> { m, s, info }
const TYPE = /^\s*(?:(?:public|protected|private|static|final|abstract|sealed|data|open|internal)\s+)*(@interface|class|interface|enum|record|object)\s+(\w+)/;
const METHOD = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|protected|private|static|final|abstract|synchronized|native|default)\s+)+(?:<[^>]+>\s+)?[\w<>[\],.?\s]+?\s+(\w+)\s*\(/;
const FIELD = /^\s*(?:(?:public|protected|private|static|final|volatile|transient)\s+)+[\w<>[\],.?\s]+?\s+(\w+)\s*(?:=|;)/;
const MAPPING = /@(Get|Post|Put|Delete|Patch|Request)Mapping\b\s*(?:\(([^)]*)\))?/;
const joinUrl = (a, b) => ('/' + [a, b].filter(Boolean).join('/')).replace(/\/+/g, '/');

function parseJava(text, info) {
  const lines = text.split('\n');
  let depth = 0, prefix = { url: '', ref: '' }, pending = null, typeCount = 0, cls = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const code = line.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, '');
    const constant = /\bString\s+([A-Z_][A-Z0-9_]*)\s*=\s*([^;]+);/.exec(line);
    if (constant) info.consts.push({ name: constant[1], value: constant[2].trim() });
    const mapped = MAPPING.exec(line);
    if (mapped) {
      const verb = mapped[1].toUpperCase();
      const args = mapped[2] || '';
      const url = /"([^"]*)"/.exec(args)?.[1] ?? '';
      const ref = url ? '' : /^\s*(?:(?:value|path)\s*=\s*)?(?:\{\s*)?((?:\w+\.)*[A-Z_][A-Z0-9_]*)/.exec(args)?.[1]?.split('.').pop() || '';
      const via = /method\s*=\s*(?:\{?\s*RequestMethod\.)?(\w+)/.exec(args)?.[1];
      pending = { method: verb === 'REQUEST' ? via || 'ANY' : verb, url, ref, line: i + 1 };
    }
    const type = TYPE.exec(line);
    if (type) {
      typeCount++;
      cls = type[2];
      info.types.push({ name: type[2], kind: type[1] === '@interface' ? 'annotation' : type[1] === 'object' ? 'class' : type[1], line: i + 1 });
      if (pending && typeCount === 1) prefix = { url: pending.url, ref: pending.ref };
      pending = null;
    } else {
      const method = METHOD.exec(line);
      if (method && !/^\s*(return|new|throw|else)\b/.test(line)) {
        info.members.push({ name: method[1], kind: 'method', line: i + 1, owner: cls });
        if (pending) { info.endpoints.push({ method: pending.method, url: pending.url, ref: pending.ref, prefix, line: pending.line, owner: cls, name: method[1] }); pending = null; }
      } else if (depth === 1 && FIELD.test(line)) {
        info.members.push({ name: FIELD.exec(line)[1], kind: 'field', line: i + 1, owner: cls });
      } else if (pending && /^\s*(public|protected|private)\b/.test(line)) pending = null;
    }
    for (const c of code) { if (c === '{') depth++; else if (c === '}') depth--; }
  }
}

const JS_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'with']);
function parseJs(text, info) {
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const cls = /^\s*(?:export\s+)?(?:default\s+)?class\s+(\w+)/.exec(line);
    if (cls) return info.types.push({ name: cls[1], kind: 'class', line: i + 1 });
    const fn = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)\s*\(/.exec(line)
      || /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/.exec(line)
      || /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?function\b/.exec(line)
      || /^\s{2,}(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{\s*$/.exec(line);
    if (fn && !JS_KEYWORDS.has(fn[1])) info.members.push({ name: fn[1], kind: 'method', line: i + 1, owner: '' });
  });
}

function infoOf(file) {
  let stat;
  try { stat = fs.statSync(file.path); } catch { return null; }
  const hit = parsed.get(file.path);
  if (hit && hit.m === stat.mtimeMs && hit.s === stat.size) return hit.info;
  const info = { types: [], members: [], endpoints: [], consts: [] };
  const ext = path.extname(file.name).toLowerCase();
  if ((JAVA.has(ext) || JS.has(ext)) && stat.size <= 400000) {
    try {
      const text = fs.readFileSync(file.path, 'utf8');
      (JAVA.has(ext) ? parseJava : parseJs)(text, info);
    } catch { /* 읽지 못하면 비워 둔다 */ }
  }
  parsed.set(file.path, { m: stat.mtimeMs, s: stat.size, info });
  return info;
}

// ---------- 이름 맞추기: 같음 > 앞 글자 > 포함 > 대문자 약자 > 순서대로 흩어진 글자 ----------
function matcher(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  if (q.includes('*') || q.includes('?')) {
    const re = new RegExp(q.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'), 'i');
    return (name) => (re.test(name) ? 2 : -1);
  }
  return (name) => {
    const low = name.toLowerCase();
    if (low === q) return 0;
    if (low.startsWith(q)) return 1;
    if (low.includes(q)) return 2;
    if (name.replace(/[^A-Z0-9]/g, '').toLowerCase().includes(q)) return 3;
    let at = 0;
    for (const c of low) if (c === q[at] && ++at === q.length) return 5;
    return -1;
  };
}
const best = (list, limit) => list.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || a[1].name.localeCompare(b[1].name)).slice(0, limit).map((x) => x[1]);

const extOk = (name, exts) => !exts?.length || exts.includes(path.extname(name).toLowerCase().slice(1));

function fileItem(f, kind) {
  const info = JAVA.has(path.extname(f.name).toLowerCase()) ? infoOf(f) : null;
  const base = f.name.replace(/\.\w+$/, '');
  const type = info?.types.find((t) => t.name === base) || info?.types[0];
  return { type: 'file', name: f.name, path: f.path, dir: f.dir, root: f.root, kind: kind || type?.kind || '' };
}

function searchFiles(id, q, { all, exts, limit }) {
  const score = matcher(q);
  if (!score) return [];
  const scored = [];
  for (const f of filesOf(id, all)) {
    if (!extOk(f.name, exts)) continue;
    let s = score(f.name);
    if (s < 0 && (f.dir + '/' + f.name).toLowerCase().includes(String(q).trim().toLowerCase())) s = 6;
    if (s >= 0) scored.push([s, f]);
  }
  return best(scored, limit).map((f) => fileItem(f));
}

function codeIndex(id, all, exts) {
  const started = Date.now();
  const out = [];
  for (const f of filesOf(id, all)) {
    const ext = path.extname(f.name).toLowerCase();
    if (!(JAVA.has(ext) || JS.has(ext)) || !extOk(f.name, exts)) continue;
    if (Date.now() - started > 4000) break;
    const info = infoOf(f);
    if (info) out.push([f, info]);
  }
  return out;
}

function searchClasses(id, q, { all, exts, limit }) {
  const score = matcher(q);
  if (!score) return [];
  const scored = [];
  for (const [f, info] of codeIndex(id, all, exts)) {
    for (const t of info.types) {
      const s = score(t.name);
      if (s >= 0) scored.push([s, { type: 'class', name: t.name, kind: t.kind, path: f.path, dir: f.dir, root: f.root, line: t.line }]);
    }
  }
  return best(scored, limit);
}

function searchSymbols(id, q, { all, exts, limit }) {
  const score = matcher(q);
  if (!score) return [];
  const scored = [];
  for (const [f, info] of codeIndex(id, all, exts)) {
    for (const m of info.members) {
      const s = score(m.name);
      if (s >= 0) scored.push([s, { type: 'symbol', name: m.name, kind: m.kind, owner: m.owner, path: f.path, dir: f.dir, root: f.root, line: m.line, file: f.name }]);
    }
  }
  return best(scored, limit);
}

function searchEndpoints(id, q, { all, limit }) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return [];
  const scored = [];
  const index = codeIndex(id, all, ['java', 'kt']);
  const consts = new Map();
  for (const [, info] of index) for (const c of info.consts) consts.set(c.name, c.value);
  // "/a" + NAME + "/b" 처럼 문자열과 다른 상수를 이어 붙인 식도 풀어 준다
  const resolve = (name, depth = 0) => {
    const expr = consts.get(name);
    if (expr === undefined || depth > 5) return '';
    return expr.split('+').map((part) => {
      const token = part.trim();
      const text = /^"([^"]*)"$/.exec(token);
      return text ? text[1] : resolve(token.split('.').pop(), depth + 1);
    }).join('');
  };
  for (const [f, info] of index) {
    for (const e of info.endpoints) {
      e.full = joinUrl(e.prefix.url || resolve(e.prefix.ref), e.url || resolve(e.ref) || (e.ref ? '{' + e.ref + '}' : ''));
      const low = e.full.toLowerCase();
      const s = low === query ? 0 : low.startsWith('/' + query.replace(/^\//, '')) ? 1 : low.includes(query) ? 2 : e.name.toLowerCase().includes(query) ? 3 : -1;
      if (s >= 0) scored.push([s, { type: 'endpoint', name: e.full, method: e.method, owner: e.owner, path: f.path, dir: f.dir, root: f.root, line: e.line, file: f.name }]);
    }
  }
  return best(scored, limit);
}

// 탭 별 검색. limit 보다 하나 더 찾아 보고, 더 있으면 more 로 알려 준다 ('… more')
function textItems(id, q, limit, exts) {
  const found = findText(id, { q, limit: limit + 1, exts });
  return found.results.map((r) => ({ type: 'text', name: r.name, path: r.file, dir: r.dir, line: r.line, col: r.col, length: r.length, text: r.text, root: '' }));
}
function everywhere(id, { q, tab, all, exts, limit = 30 }) {
  const opts = (n) => ({ all, exts, limit: n + 1 });
  const page = (list, n) => ({ items: list.slice(0, n), more: list.length > n });
  if (tab === 'files') return page(searchFiles(id, q, opts(limit)), limit);
  if (tab === 'classes') return page(searchClasses(id, q, opts(limit)), limit);
  if (tab === 'symbols') return page(searchSymbols(id, q, opts(limit)), limit);
  if (tab === 'endpoints') return page(searchEndpoints(id, q, opts(limit)), limit);
  if (tab === 'text') return page(textItems(id, q, limit, exts), limit);
  // All: 종류별로 조금씩 모으고 남는 자리는 글자 찾기 결과로 채운다
  const scale = Math.max(1, limit / 15);
  const quota = (n) => Math.round(n * scale);
  const take = (list, n) => ({ list: list.slice(0, n), extra: list.length > n });
  const classes = take(searchClasses(id, q, opts(quota(6))), quota(6));
  const seen = new Set(classes.list.map((c) => c.path));
  const files = take(searchFiles(id, q, opts(quota(6) + seen.size)).filter((f) => !seen.has(f.path)), quota(6));
  const symbols = take(searchSymbols(id, q, opts(quota(4))), quota(4));
  const endpoints = take(searchEndpoints(id, q, opts(quota(3))), quota(3));
  const head = [...classes.list, ...files.list, ...symbols.list, ...endpoints.list];
  const room = Math.max(0, limit - head.length);
  const text = room ? textItems(id, q, room, exts) : [];
  return { items: [...head, ...text.slice(0, room)], more: text.length > room || classes.extra || files.extra || symbols.extra || endpoints.extra };
}

// ---------- 파일 안의 글자 찾기 ----------
function findText(id, { q, matchCase, word, regex, multi, mask, only, dir, module: moduleName, limit = 500, exts }) {
  if (!String(q || '').length) return { results: [], files: 0 };
  const source = regex ? q : String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let pattern;
  try { pattern = new RegExp(word ? `\\b(?:${source})\\b` : source, (matchCase ? 'g' : 'gi') + (multi ? 'ms' : '')); } catch (e) { throw new Error('정규식이 올바르지 않습니다: ' + e.message); }
  const masks = String(mask || '').split(/[,\s;]+/).filter(Boolean)
    .map((m) => new RegExp('^' + m.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'));
  const onlySet = only?.length ? new Set(only.map((p) => p.toLowerCase())) : null;
  let under = null;
  if (dir) {
    const real = path.resolve(dir).toLowerCase();
    if (!foldersOf(id).some((f) => { const r = path.relative(path.resolve(f), path.resolve(dir)); return !r.startsWith('..') && !path.isAbsolute(r); })) throw new Error('작업 폴더 밖의 경로입니다.');
    under = real + path.sep;
  }
  const results = [];
  const hitFiles = new Set();
  const started = Date.now();
  let truncated = false;
  for (const f of filesOf(id)) {
    if (results.length >= limit || Date.now() - started > 6000) { truncated = true; break; }
    if (BINARY.test(f.name) || !extOk(f.name, exts) || (masks.length && !masks.some((m) => m.test(f.name)))) continue;
    if (moduleName && f.root !== moduleName) continue;
    if (under && !(f.path.toLowerCase() + path.sep).startsWith(under) && !f.path.toLowerCase().startsWith(under)) continue;
    if (onlySet && !onlySet.has(f.path.toLowerCase())) continue;
    let text;
    try {
      if (fs.statSync(f.path).size > 1e6) continue;
      const buffer = fs.readFileSync(f.path);
      if (buffer.includes(0)) continue;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('euc-kr').decode(buffer); }
    } catch { continue; }
    const lines = text.split(/\r?\n/);
    if (multi) {
      pattern.lastIndex = 0;
      for (const m of text.replace(/\r\n/g, '\n').matchAll(pattern)) {
        if (!m[0].length) continue;
        const before = text.replace(/\r\n/g, '\n').slice(0, m.index);
        const row = before.split('\n').length;
        hitFiles.add(f.path);
        results.push({ file: f.path, name: f.name, dir: f.dir, root: f.root, line: row, col: m.index - (before.lastIndexOf('\n') + 1), length: Math.min(m[0].split('\n')[0].length, 300), text: (lines[row - 1] || '').slice(0, 300) });
        if (results.length >= limit) break;
      }
      continue;
    }
    for (let i = 0; i < lines.length; i++) {
      pattern.lastIndex = 0;
      const m = pattern.exec(lines[i]);
      if (!m) continue;
      hitFiles.add(f.path);
      results.push({ file: f.path, name: f.name, dir: f.dir, root: f.root, line: i + 1, col: m.index, length: m[0].length || 1, text: lines[i].slice(0, 300) });
      if (results.length >= limit) break;
    }
  }
  return { results, files: hitFiles.size, truncated };
}

const modulesOf = (id) => foldersOf(id).map((f) => ({ name: path.basename(f), path: f }));

// 작업 폴더 안에서 이름이 같은 파일들
const namedFiles = (id, name) => filesOf(id).filter((f) => f.name.toLowerCase() === String(name).toLowerCase());

module.exports = { everywhere, findText, modulesOf, namedFiles };
