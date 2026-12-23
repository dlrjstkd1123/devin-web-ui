// 인텔리제이식 찾기: Shift Shift (Search Everywhere), Ctrl+Shift+F (Find in Files), 파일 끌어다 놓기
const ask = async (kind, params) => {
  const res = await fetch(`/${kind}?${new URLSearchParams({ ws: workspace, ...params })}`, { headers: { 'x-devin-ui': '1' } }).catch(() => null);
  return res ? res.json().catch(() => ({ error: '읽지 못했습니다.' })) : { error: 'UI 서버에 연결할 수 없습니다.' };
};

// ---------- 아이콘 ----------
const svgOf = (cls, inner) => { const n = el('i', cls); n.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${inner}</svg>`; return n; };
const badge = (letter, color) => `<circle cx="8" cy="8" r="6.6" fill="none" stroke="${color}" stroke-width="1.2"/><text x="8" y="11.4" text-anchor="middle" font-size="9.5" font-family="Segoe UI,Arial,sans-serif" fill="${color}">${letter}</text>`;
const KIND_ICON = {
  class: badge('C', '#5a9cf5'), interface: badge('I', '#5fb85b'), enum: badge('E', '#5a9cf5'), annotation: badge('@', '#5a9cf5'), record: badge('R', '#5a9cf5'),
  method: badge('m', '#b98bdc'), field: badge('f', '#e0905a'),
  endpoint: '<circle cx="8" cy="8" r="6.2" fill="none" stroke="#5fb85b" stroke-width="1.2"/><path d="M1.8 8h12.4M8 1.8c2.6 2.4 2.6 10.6 0 12.4M8 1.8c-2.6 2.4-2.6 10.6 0 12.4" fill="none" stroke="#5fb85b" stroke-width="1.1"/>',
  xml: '<text x="8" y="11.6" text-anchor="middle" font-size="11" font-family="Consolas,monospace" font-weight="700" fill="#e8834a">&lt;&gt;</text>',
  props: '<path d="M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM8 1.5l1 1.6 1.9-.3.5 1.8 1.8.7-.5 1.8 1.2 1.5-1.4 1.2.1 1.9-1.9.2-1 1.6L8 13.4l-1.8.9-1-1.6-1.9-.2.1-1.9L2.1 9.4l1.2-1.5-.5-1.8 1.8-.7.5-1.8 1.9.3z" fill="none" stroke="#a0a4ab" stroke-width="1"/>',
  text: '<rect x="2" y="2" width="12" height="12" rx="2.5" fill="none" stroke="#848f97" stroke-width="1.2"/><path d="M5.2 5.6h5.6M8 5.6v5.2" stroke="#848f97" stroke-width="1.3" stroke-linecap="round"/>',
  action: '<path d="M9 1.5 3.5 9h4L7 14.5 12.5 7h-4z" fill="none" stroke="#e0b84a" stroke-width="1.2" stroke-linejoin="round"/>',
};
const moduleIcon = () => svgOf('semod', '<path d="M1.8 4.2c0-.6.4-1 1-1h3.1l1.3 1.5h6c.6 0 1 .4 1 1v6.3c0 .6-.4 1-1 1H2.8c-.6 0-1-.4-1-1z" fill="none" stroke="#a0a4ab" stroke-width="1.1"/><rect x="9.3" y="8.2" width="4.2" height="4.2" rx=".8" fill="#3574f0"/>');
const kindOf = (item) => {
  if (item.type === 'class' || item.type === 'symbol' || item.type === 'endpoint') return item.type === 'class' ? item.kind || 'class' : item.type === 'symbol' ? item.kind : 'endpoint';
  if (item.type === 'action') return 'action';
  if (item.type === 'text') return 'text';
  if (item.kind) return item.kind;
  if (/\.xml$/i.test(item.name)) return 'xml';
  if (/\.(java|kt)$/i.test(item.name)) return 'class';
  if (/\.(properties|ya?ml|conf|ini)$/i.test(item.name)) return 'props';
  return '';
};
const itemIcon = (item) => { const k = kindOf(item); return KIND_ICON[k] ? svgOf('seico', KIND_ICON[k]) : fileIcon(item.name); };
const ICON_SEARCH = '<svg viewBox="0 0 16 16"><circle cx="6.6" cy="6.6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="m9.8 9.8 4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg><svg class="caret" viewBox="0 0 8 8"><path d="M1 2.5 4 5.5 7 2.5" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>';
const ICON_FILTER = '<svg viewBox="0 0 16 16"><path d="M2 3h12l-4.6 5.4V13l-2.8-1.4V8.4z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
const ICON_DOCK = '<svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6 6.2v3.8h3.8M6 10l4.4-4.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
const ICON_PIN = '<svg viewBox="0 0 16 16"><path d="M10 2.2 13.8 6l-1.4.6-2 2 .2 2.4-1 1L7 9.3l-3.6 3.6-.8-.8L6.2 8.5 3.5 5.8l1-1 2.4.2 2-2z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>';
const ICON_WRAP = '<svg viewBox="0 0 16 16"><path d="M2.5 4.5h8.2a2.8 2.8 0 0 1 0 5.6H5.5M5.5 10.1l1.9-1.9M5.5 10.1l1.9 1.9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_ARROW = '<svg viewBox="0 0 8 8"><path d="M1 2.5 4 5.5 7 2.5" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>';
$('sesearch').innerHTML = $('fifsearch').innerHTML = ICON_SEARCH;
$('sefilter').innerHTML = $('fiffilter').innerHTML = ICON_FILTER;
$('sedock').innerHTML = ICON_DOCK;
$('fifpin').innerHTML = ICON_PIN;
$('fifwrap').innerHTML = ICON_WRAP;
$('fifmaskmenu').innerHTML = ICON_ARROW;

// ---------- 최근 연 파일 ----------
const recentKey = () => 'recentfiles:' + workspace;
const recentList = () => { try { return JSON.parse(localStorage.getItem(recentKey()) || '[]'); } catch { return []; } };
function rememberRecent(target) {
  if (PANE || !workspace) return;
  const list = [target, ...recentList().filter((p) => p !== target)].slice(0, 30);
  localStorage.setItem(recentKey(), JSON.stringify(list));
}
const relDir = (path) => {
  const parts = path.split(/[\\/]/);
  const root = folders.map((f) => f.toLowerCase()).find((f) => path.toLowerCase().startsWith(f + '\\') || path.toLowerCase().startsWith(f + '/'));
  return root ? parts.slice(root.split(/[\\/]/).length, -1).join('/') : parts.slice(-4, -1).join('/');
};
const rootName = (path) => {
  const root = folders.find((f) => path.toLowerCase().startsWith(f.toLowerCase() + '\\') || path.toLowerCase().startsWith(f.toLowerCase() + '/'));
  return root ? root.split(/[\\/]/).at(-1) : '';
};
const recentItem = (path) => ({ type: 'file', name: path.split(/[\\/]/).at(-1), path, dir: relDir(path), root: rootName(path), kind: '' });
// com/…/File.java (src/main/java 아래 경로) 처럼 보여 주는 아래 줄
const whereOf = (item) => {
  if (item.type === 'action') return item.hint || '';
  const full = [item.dir, item.type === 'endpoint' || item.type === 'symbol' ? item.file : item.name].filter(Boolean).join('/');
  return (full.replace(/^.*?src\/(?:main|test)\/(?:java|kotlin|resources)\//, '') || full) + '';
};

// ---------- 한 줄 색칠: 주석은 어떤 줄이든 초록 ----------
function lineParts(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  const hashStyle = /^(py|sh|yml|yaml|properties|conf|ini|toml|env|gitignore)$/.test(ext);
  const sqlStyle = ext === 'sql';
  const whole = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$)|<!--)/.test(text)
    || (/-->\s*$/.test(text) && !text.includes('<!--')) || (text.includes('*/') && !text.includes('/*') && /^\s*[\w@(]/.test(text) === false)
    || (hashStyle && /^\s*#/.test(text)) || (sqlStyle && /^\s*--/.test(text));
  if (whole) return [[text, /^\s*(?:\/\*\*|\*(?:\s|\/|$))/.test(text) ? 'd' : 'c']];
  return tokenLines(name, text)[0] || [[text, '']];
}
// parts 에서 [from, to) 글자를 <mark> 로 감싼다
function marked(parts, from, to) {
  const nodes = [];
  let at = 0;
  for (const [piece, kind] of parts) {
    const end = at + piece.length;
    const cls = kind ? 'tk-' + kind : '';
    const cut = [Math.max(from, at) - at, Math.min(to, end) - at];
    const add = (text, hit) => { if (text) nodes.push(hit ? el('mark', cls, text) : cls ? el('span', cls, text) : text); };
    if (cut[0] >= cut[1]) add(piece, false);
    else { add(piece.slice(0, cut[0]), false); add(piece.slice(cut[0], cut[1]), true); add(piece.slice(cut[1]), false); }
    at = end;
  }
  return nodes;
}

// 찾은 줄들을 파일별로 묶어 그린다 (Find Window)
function resultNodes(results, onPick) {
  const nodes = [];
  let group = '';
  const count = new Map();
  for (const r of results) count.set(r.file, (count.get(r.file) || 0) + 1);
  for (const r of results) {
    if (r.file !== group) {
      group = r.file;
      const head = el('div', 'fhead');
      head.append(itemIcon({ name: r.name }), el('b', '', r.name), el('small', 'sedim', r.dir), el('span', 'fcount', String(count.get(r.file))), el('span', 'seroot', r.root || ''));
      nodes.push(head);
    }
    const row = el('div', 'frow');
    const shown = r.text.replace(/^\s+/, '');
    const shift = r.text.length - shown.length;
    const text = el('span', 'ftext');
    text.append(...marked(lineParts(r.name, shown), r.col - shift, r.col - shift + r.length));
    row.append(el('i', '', r.line), text);
    row.title = r.file;
    row.onclick = () => onPick(r);
    nodes.push(row);
  }
  return nodes;
}

// ---------- 열기 ----------
async function openAt(path, line, col = 0, length = 0) {
  await pickFile(path);
  if (!line || openPath !== path || !opened?.readable) return;
  const lines = $('editor').value.split('\n');
  let offset = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) offset += lines[i].length + 1;
  const place = () => { $('code').scrollTop = Math.max(0, (line - 1) * 20 - $('code').clientHeight / 3); };
  place();
  $('editor').focus({ preventScroll: true });
  $('editor').setSelectionRange(offset + col, offset + col + length);
  place();
}
async function openRight(path) {
  await pickFile(path);
  if (typeof moveTab === 'function') moveTab({ file: path }, 1);
}

// ---------- 파일 종류 거르기 (깔때기 단추) ----------
const FILTERS = [['All types', ''], ['Java', 'java,kt'], ['JS / Vue / TS', 'js,jsx,ts,tsx,vue,mjs'], ['XML', 'xml'], ['SQL', 'sql'], ['Properties / YAML', 'properties,yml,yaml']];
function pickMenu(anchor, rows, current, choose) {
  document.querySelector('.sepop')?.remove();
  const menu = el('div', 'sepop');
  for (const [label, value] of rows) {
    const row = el('button', value === current ? 'on' : '', label);
    row.type = 'button';
    row.onmousedown = (e) => { e.preventDefault(); menu.remove(); choose(value); };
    menu.append(row);
  }
  const box = anchor.getBoundingClientRect();
  menu.style.cssText = `left:${Math.max(8, box.right - 190)}px;top:${box.bottom + 4}px`;
  anchor.closest('dialog').append(menu);
  const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off, true); } };
  setTimeout(() => document.addEventListener('mousedown', off, true));
}

// ======================================================
// Search Everywhere (Shift Shift)
// ======================================================
const TABS = ['all', 'classes', 'files', 'symbols', 'actions', 'text', 'endpoints'];
const ACTIONS = [
  ['새 대화', 'start', 'Start a new chat'], ['파일 탭 열기', 'tabfiles', 'Show the file tree'], ['변경 탭 열기', 'tabgit', 'Show changed files'], ['MCP · 스킬 탭 열기', 'tabtools', 'Show MCP servers and skills'],
  ['CLI 터미널', 'termbtn', 'Use Devin CLI as a terminal'], ['라이트 / 다크 모드 전환', 'theme', 'Toggle light / dark theme'], ['전체화면', 'full', 'Toggle full screen'],
  ['워크스페이스 추가', 'addws', 'Add a .code-workspace file'], ['폴더 추가', 'adddir', 'Add a folder'], ['새 워크스페이스', 'newws', 'Make a workspace from folders'], ['서브에이전트 보기', 'agentopen', 'Show the sub-agent diagram'],
  ['Find in Files', () => openFif(), 'Search text in all files  (Ctrl+Shift+F)'],
];
const COMMANDS = [['classes', 'Classes'], ['files', 'Files'], ['symbols', 'Symbols'], ['actions', 'Actions'], ['text', 'Text'], ['endpoints', 'Endpoints']];

let seTab = 'all', seRows = [], seAt = 0, seRun = 0, seTimer = 0, seExts = '', seLimit = 15, seQuery = '';
const input = () => $('findinput');

function markSE() {
  seRows.forEach((r, i) => r.node.classList.toggle('on', i === seAt));
  const cur = seRows[seAt];
  cur?.node.scrollIntoView({ block: 'nearest' });
  $('sewhere').textContent = cur ? whereOf(cur.item) : '';
  $('sesplit').hidden = !cur || cur.item.type === 'action' || cur.item.type === 'command';
}

function chooseSE(row) {
  const { item } = row;
  if (item.type === 'command') { setTab(item.tab); input().value = ''; input().focus(); return runSE(); }
  closeFinder();
  if (item.type === 'action') return typeof item.run === 'function' ? item.run() : $(item.run)?.click();
  openAt(item.path, item.line, item.col || 0, item.length || 0);
}

function renderSE(items, note, more = false) {
  seRows = [];
  seAt = 0;
  const q = input().value.trim();
  const nodes = [];
  for (const item of items) {
    const row = el('div', 'serow');
    const name = el('span', 'sename');
    if (item.type === 'text') {
      const shown = item.text.replace(/^\s+/, '');
      const shift = item.text.length - shown.length;
      name.className = 'sename setext';
      name.append(...marked(lineParts(item.name, shown), item.col - shift, item.col - shift + item.length));
      row.append(itemIcon(item), name, el('span', 'sefile', `${item.name} ${item.line}`));
    } else if (item.type === 'command') {
      row.append(el('i', 'seico'), el('b', '', '/' + item.tab), el('small', 'sedim', item.label));
    } else {
      name.append(item.name);
      const sub = item.type === 'symbol' ? `${item.owner ? item.owner + ' ' : ''}(${item.file})`
        : item.type === 'endpoint' ? `${item.method} · ${item.owner}`
          : item.type === 'action' ? item.hint : item.dir;
      row.append(itemIcon(item), name, el('small', 'sedim', sub));
      if (item.type === 'endpoint') row.append(el('small', 'sedim', item.dir));
      if (item.root) row.append(el('span', 'seroot', item.root), moduleIcon());
    }
    row.onmousemove = () => { const i = seRows.findIndex((r) => r.node === row); if (i >= 0 && i !== seAt) { seAt = i; markSE(); } };
    const entry = { node: row, item };
    row.onclick = () => chooseSE(entry);
    seRows.push(entry);
    nodes.push(row);
  }
  if (!nodes.length) nodes.push(el('p', 'senote', note || (q ? 'Nothing found' : '')));
  else if (note) nodes.push(el('p', 'sebelow', note));
  if (more) {
    const rest = el('p', 'semore', '… more');
    rest.onclick = () => { seLimit += 15; runSE(true); };
    nodes.push(rest);
  }
  $('findlist').replaceChildren(...nodes);
  markSE();
}

async function runSE(keep = false) {
  const q = input().value;
  if (!keep && q !== seQuery) seLimit = 15;
  seQuery = q;
  const run = ++seRun;
  $('sehint').hidden = Boolean(q);
  if (q.startsWith('/')) {
    const word = q.slice(1).toLowerCase();
    return renderSE(COMMANDS.filter(([tab]) => tab.startsWith(word)).map(([tab, label]) => ({ type: 'command', tab, label })));
  }
  const actions = ACTIONS.filter(([name]) => name.toLowerCase().includes(q.trim().toLowerCase())).map(([name, run, hint]) => ({ type: 'action', name, run, hint }));
  if (seTab === 'actions') return renderSE(actions);
  if (!q.trim()) return renderSE(seTab === 'all' || seTab === 'files' || seTab === 'classes' ? recentList().map(recentItem) : []);
  const data = await ask('everywhere', { q, tab: seTab, all: $('sepath').checked ? '1' : '0', exts: seExts, limit: String(seLimit) });
  if (run !== seRun) return;
  if (data.error) return renderSE([], data.error);
  const keepAt = keep ? seAt : 0;
  renderSE(seTab === 'all' ? [...data.items, ...actions.slice(0, 4)] : data.items, '', data.more);
  if (keep) { seAt = Math.min(keepAt, seRows.length - 1); markSE(); }
}

function setTab(tab) {
  seTab = tab;
  seLimit = 15;
  for (const b of $('setabs').children) b.classList.toggle('on', b.dataset.tab === tab);
}

function openFinder(tab = 'all', preset) {
  if (!workspace) return toast('먼저 워크스페이스를 여세요', 'warning');
  if ($('fif').open) $('fif').close();
  stopDrop($('finder'));
  if (!$('finder').open) $('finder').showModal();
  setTab(tab);
  if (preset !== undefined) input().value = preset;
  input().focus();
  input().select();
  runSE();
}
function closeFinder() { document.querySelector('.sepop')?.remove(); dropClose($('finder')); }

for (const b of $('setabs').children) b.onclick = () => { setTab(b.dataset.tab); input().focus(); runSE(); };
$('sepath').onchange = runSE;
$('sefilter').onclick = () => pickMenu($('sefilter'), FILTERS, seExts, (value) => { seExts = value; $('sefilter').classList.toggle('active', Boolean(value)); runSE(); });
$('sedock').onclick = () => { const q = input().value; closeFinder(); openFif(q.startsWith('/') ? '' : q); };
$('sesplit').onclick = () => { const row = seRows[seAt]; if (!row?.item.path) return; closeFinder(); openRight(row.item.path); };
input().oninput = () => { clearTimeout(seTimer); seTimer = setTimeout(runSE, 120); $('sehint').hidden = Boolean(input().value); };
$('finder').addEventListener('cancel', (e) => { e.preventDefault(); closeFinder(); });
$('finder').addEventListener('click', (e) => { if (e.target === $('finder')) closeFinder(); });
$('finder').onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (seRows.length) { seAt = (seAt + (e.key === 'ArrowDown' ? 1 : -1) + seRows.length) % seRows.length; markSE(); }
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const at = TABS.indexOf(seTab);
    setTab(TABS[(at + (e.shiftKey ? -1 : 1) + TABS.length) % TABS.length]);
    runSE();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const row = seRows[seAt];
    if (row) e.shiftKey ? (row.item.path && (closeFinder(), openRight(row.item.path))) : chooseSE(row);
  }
};

// ======================================================
// Find in Files (Ctrl+Shift+F)
// ======================================================
const fif = { scope: 'project', exts: '', pinned: false, results: [], files: 0, run: 0, timer: 0, at: 0, rows: [], truncated: false };
const opts = { matchCase: false, word: false, regex: false, multi: false };
const SCOPES = [['Project Files', 'project'], ['Open Files', 'open'], ['Changed Files', 'changed']];

function fifParams() {
  const params = { q: $('fifinput').value, case: opts.matchCase ? '1' : '0', word: opts.word ? '1' : '0', regex: opts.regex ? '1' : '0', multi: opts.multi ? '1' : '0', exts: fif.exts };
  if ($('fifmaskcheck').checked && $('fifmask').value.trim()) params.mask = $('fifmask').value.trim();
  if (fif.scope === 'module') params.module = $('fifmodule').value;
  if (fif.scope === 'directory') params.dir = $('fifdir').value.trim();
  if (fif.scope === 'scope' && $('fifscopepick').value !== 'project') params.only = JSON.stringify($('fifscopepick').value === 'open' ? openFiles() : changes.map((c) => c.file));
  return params;
}

function selectFif(i, scroll = true) {
  fif.at = Math.max(0, Math.min(i, fif.rows.length - 1));
  fif.rows.forEach((r, n) => r.node.classList.toggle('on', n === fif.at));
  const cur = fif.rows[fif.at];
  if (!cur) return;
  if (scroll) cur.node.scrollIntoView({ block: 'nearest' });
  previewFor(cur.item);
}
function pickFif(i) { const r = fif.rows[i]?.item; if (!r) return; if (!fif.pinned) $('fif').close(); openAt(r.file, r.line, r.col, r.length); }

// 미리보기: 찾은 줄이 있는 파일을 코드 색과 함께 보여 준다
const previewText = new Map();
let previewOf = null;
async function previewFor(r) {
  previewOf = r;
  $('fifpvname').textContent = r.name;
  $('fifpvdir').textContent = r.dir;
  let text = previewText.get(r.file);
  if (text === undefined) {
    const data = await readPath('file', r.file);
    text = data.text !== undefined ? data.text.replace(/\r\n/g, '\n') : null;
    if (previewText.size > 20) previewText.clear();
    previewText.set(r.file, text);
  }
  if (previewOf !== r) return;
  const box = $('fifcode');
  if (text === null) return box.replaceChildren(el('p', 'senote', 'No preview'));
  const all = text.split('\n');
  const start = all.length > 4000 ? Math.max(0, r.line - 200) : 0;
  const end = all.length > 4000 ? Math.min(all.length, start + 800) : all.length;
  const slice = all.slice(start, end).join('\n');
  const tokens = tokenLines(r.name, slice);
  const unit = indentUnit(slice);
  const rows = tokens.map((parts, i) => {
    const no = start + i + 1;
    const row = el('div', 'pl' + (no === r.line ? ' cur' : ''));
    const code = el('span', 'pc');
    if (no === r.line) code.append(...marked(parts, r.col, r.col + r.length));
    else code.append(...lineNodes(parts, unit), '\n');
    row.append(el('i', '', no), code);
    return row;
  });
  box.replaceChildren(...rows);
  box.scrollTop = Math.max(0, (r.line - start - 1) * 22 - 110);
}

function showFif(data, error) {
  fif.results = data?.results || [];
  fif.files = data?.files || 0;
  fif.truncated = Boolean(data?.truncated);
  const q = $('fifinput').value;
  const has = fif.results.length > 0;
  $('fif').classList.toggle('hasres', has);
  $('fiflist').hidden = !has;
  $('fifpreview').hidden = !has;
  $('fifempty').hidden = has;
  $('fifempty').textContent = error || (!q ? 'Type search query to find in files' : 'Nothing found');
  $('fifopen').disabled = !has;
  $('fifcount').textContent = has ? `${fif.results.length}${fif.truncated ? '+' : ''} matches in ${fif.files} files` : '';
  $('fifclear').hidden = !q;
  fif.rows = fif.results.map((r, i) => {
    const row = el('div', 'fifrow');
    const shown = r.text.replace(/^\s+/, '');
    const shift = r.text.length - shown.length;
    const text = el('span', 'ftext');
    text.append(...marked(lineParts(r.name, shown), r.col - shift, r.col - shift + r.length));
    row.append(text, el('span', 'sefile', `${r.name} ${r.line}`));
    row.title = r.file;
    row.onclick = () => selectFif(i, false);
    row.ondblclick = () => pickFif(i);
    return { node: row, item: r };
  });
  $('fiflist').replaceChildren(...fif.rows.map((r) => r.node));
  if (has) selectFif(0, false);
}

async function runFif() {
  const run = ++fif.run;
  $('fifclear').hidden = !$('fifinput').value;
  if (!$('fifinput').value) return showFif(null);
  $('fifcount').textContent = 'Searching…';
  const data = await ask('grep', fifParams());
  if (run !== fif.run) return;
  showFif(data.error ? null : data, data.error);
}
const lazyFif = () => { clearTimeout(fif.timer); fif.timer = setTimeout(runFif, 300); };

async function openFif(preset) {
  if (!workspace) return toast('먼저 워크스페이스를 여세요', 'warning');
  if ($('finder').open) $('finder').close();
  if (!$('fif').open) $('fif').showModal();
  if (preset !== undefined) $('fifinput').value = preset;
  const { modules = [] } = await ask('modules', {});
  $('fifmodule').replaceChildren(...modules.map((m) => new Option(m.name, m.name)));
  $('fifinput').focus();
  $('fifinput').select();
  runFif();
}

function setScope(scope) {
  fif.scope = scope;
  for (const b of $('fifscope').querySelectorAll('button[data-scope]')) b.classList.toggle('on', b.dataset.scope === scope);
  $('fifmodule').hidden = scope !== 'module';
  $('fifdir').hidden = scope !== 'directory';
  $('fifscopepick').hidden = $('fifscopedots').hidden = scope !== 'scope';
  if (scope === 'directory' && !$('fifdir').value) $('fifdir').value = folders[0] || '';
  runFif();
}
for (const b of $('fifscope').querySelectorAll('button[data-scope]')) b.onclick = () => setScope(b.dataset.scope);
for (const id of ['fifmodule', 'fifscopepick']) $(id).onchange = runFif;
$('fifscopedots').onclick = () => pickMenu($('fifscopedots'), SCOPES, $('fifscopepick').value, (value) => { $('fifscopepick').value = value; runFif(); });
$('fifdir').oninput = lazyFif;
$('fifinput').oninput = lazyFif;
$('fifclear').onclick = () => { $('fifinput').value = ''; $('fifinput').focus(); runFif(); };
$('fifmask').oninput = () => { $('fifmaskcheck').checked = Boolean($('fifmask').value.trim()); lazyFif(); };
$('fifmaskcheck').onchange = runFif;
$('fifmaskmenu').onclick = () => pickMenu($('fifmaskmenu'), ['*.java', '*.xml', '*.js', '*.vue', '*.properties', '*.sql', '*.html'].map((m) => [m, m]), $('fifmask').value, (m) => { $('fifmask').value = m; $('fifmaskcheck').checked = true; runFif(); });
$('fiffilter').onclick = () => pickMenu($('fiffilter'), FILTERS, fif.exts, (value) => { fif.exts = value; $('fiffilter').classList.toggle('active', Boolean(value)); runFif(); });
$('fifpin').onclick = () => { fif.pinned = !fif.pinned; $('fifpin').classList.toggle('active', fif.pinned); $('fifpin').title = fif.pinned ? 'Pinned: stays open' : 'Pin'; };
for (const [id, key] of [['fifcase', 'matchCase'], ['fifword', 'word'], ['fifregex', 'regex'], ['fifwrap', 'multi']]) {
  $(id).onclick = () => { opts[key] = !opts[key]; $(id).classList.toggle('on', opts[key]); runFif(); };
}
$('fif').addEventListener('click', (e) => { if (e.target === $('fif')) $('fif').close(); });
$('fif').onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter' && e.ctrlKey && !$('fifopen').disabled) { e.preventDefault(); $('fifopen').click(); }
  else if (e.key === 'Enter' && e.target === $('fifinput')) { e.preventDefault(); pickFif(fif.at); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && fif.rows.length && !(e.target.tagName === 'SELECT')) { e.preventDefault(); selectFif(fif.at + (e.key === 'ArrowDown' ? 1 : -1)); }
};

// ---------- Find Window: 결과를 띄워 두고 계속 보기 ----------
const findTabs = []; // { query, results, files }
let findTab = 0;
function renderFindWin() {
  $('fwtabs').replaceChildren(...findTabs.map((t, i) => {
    const tab = el('button', i === findTab ? 'on' : '', `Find: ${t.query}`);
    tab.type = 'button';
    tab.onclick = () => { findTab = i; renderFindWin(); };
    const off = el('span', 'x', '×');
    off.onclick = (e) => { e.stopPropagation(); findTabs.splice(i, 1); findTab = Math.min(findTab, findTabs.length - 1); findTabs.length ? renderFindWin() : $('findwin').close(); };
    tab.append(off);
    return tab;
  }));
  const t = findTabs[findTab];
  $('fwlist').replaceChildren(...(t ? resultNodes(t.results, (r) => openAt(r.file, r.line, r.col, r.length)) : []));
}
$('fifopen').onclick = () => {
  if (!fif.results.length) return;
  const entry = { query: $('fifinput').value, results: fif.results, files: fif.files };
  if ($('fifnew').checked || !findTabs.length) { findTabs.push(entry); findTab = findTabs.length - 1; } else findTabs[findTab] = entry;
  $('fif').close();
  if (!$('findwin').open) $('findwin').show();
  renderFindWin();
};
$('fwclose').onclick = () => $('findwin').close();

// ======================================================
// 단축키: Shift 두 번 = Search Everywhere, Ctrl+Shift+F = Find in Files (한글 입력 상태에서도 되도록 code 로 본다)
// ======================================================
let lastShift = 0, otherKey = false;
document.addEventListener('keydown', (e) => { if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) otherKey = false; }, true);
document.addEventListener('keydown', (e) => {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') return;
  otherKey = true;
  if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'KeyF') {
    e.preventDefault();
    const box = document.activeElement;
    const picked = box?.selectionStart !== undefined && box.selectionStart !== box.selectionEnd ? box.value.slice(box.selectionStart, box.selectionEnd) : String(getSelection());
    openFif(picked && !picked.includes('\n') ? picked : undefined);
  }
});
document.addEventListener('keyup', (e) => {
  if (e.code !== 'ShiftLeft' && e.code !== 'ShiftRight') return;
  const now = Date.now();
  if (!otherKey && now - lastShift < 450) { lastShift = 0; openFinder('all'); }
  else lastShift = otherKey ? 0 : now;
  otherKey = false;
});

// ======================================================
// 입력창에 파일 끌어다 놓기
// ======================================================
const attached = []; // 이번 요청에 붙인 파일 경로
function renderAttached() {
  const box = $('attached');
  box.hidden = !attached.length;
  box.replaceChildren(...attached.map((path) => {
    const chip = el('span', 'achip');
    const link = el('span', 'alink'); // 첨부한 파일은 눌러도 열지 않는다
    link.title = path;
    link.append(fileIcon(fileName(path)), fileName(path));
    const off = el('button', 'aoff', '×');
    off.type = 'button';
    off.title = '빼기';
    off.onclick = () => { attached.splice(attached.indexOf(path), 1); renderAttached(); };
    chip.append(link, off);
    return chip;
  }));
}
function attach(path) {
  if (!attached.some((p) => p.toLowerCase() === path.toLowerCase())) attached.push(path);
  renderAttached();
  $('input').focus();
}
const attachedText = () => (attached.length ? '\n\n첨부 파일:\n' + attached.map((p) => '- ' + p).join('\n') : '');
function clearAttached() { attached.length = 0; renderAttached(); }

document.addEventListener('dragstart', (e) => {
  const node = e.target.closest?.('#tree .node');
  if (!node?.dataset.path) return;
  e.dataTransfer.setData('application/x-devin-path', node.dataset.path);
  e.dataTransfer.setData('text/plain', node.dataset.path);
  e.dataTransfer.effectAllowed = 'copy';
});

// 탐색기에서 끌어온 것: 브라우저는 이름·크기·수정 시각만 알려 준다.
// 서버가 이 컴퓨터에서 그 셋이 똑같은 파일을 찾아 진짜 경로를 붙인다 (복사하지 않는다)
async function attachDropped(file) {
  const res = await fetch('/api/attachLocate', { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: JSON.stringify({ ws: workspace, name: file.name, size: file.size, mtime: file.lastModified }) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (data.path) return attach(data.path);
  toast(`'${file.name}' 의 경로를 찾지 못했습니다. 탐색기에서 파일을 복사(Ctrl+C)한 뒤 입력창에 붙여넣기(Ctrl+V) 해 보세요`, 'warning');
}

// 탐색기에서 복사한 파일을 붙여넣으면 클립보드에 있는 진짜 경로를 쓴다
$('input').addEventListener('paste', async (e) => {
  if (!e.clipboardData?.files?.length) return;
  e.preventDefault();
  const files = [...e.clipboardData.files];
  const res = await fetch('/api/clipboardFiles', { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: '{}' }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (data.paths?.length) return data.paths.forEach(attach);
  for (const file of files) attachDropped(file); // 클립보드에 경로가 없으면(스크린샷 등) 끌어다 놓은 것처럼 찾아 본다
});

// 화면 어디에 놓아도 첨부된다 (팝업 안은 그 팝업이 따로 받는다)
const dragKinds = (e) => [...(e.dataTransfer?.types || [])];
const takesDrop = (e) => {
  const kinds = dragKinds(e);
  return (kinds.includes('application/x-devin-path') || kinds.includes('Files')) && !e.target.closest?.('dialog[open]');
};
document.addEventListener('dragover', (e) => {
  if (!takesDrop(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('filedrag');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('filedrag'); });
document.addEventListener('drop', (e) => {
  document.body.classList.remove('filedrag');
  if (!takesDrop(e)) return;
  const path = e.dataTransfer.getData('application/x-devin-path');
  if (path) { e.preventDefault(); return attach(path); }
  if (e.dataTransfer.files.length) { e.preventDefault(); for (const file of e.dataTransfer.files) attachDropped(file); }
});
document.addEventListener('dragend', () => document.body.classList.remove('filedrag'));
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });

// 보낸 글 안의 '첨부 파일' 경로는 눌러서 열 수 있게
function linkAttached(node) {
  const at = node.textContent.indexOf('\n\n첨부 파일:\n');
  if (at < 0) return node;
  const head = node.textContent.slice(0, at);
  const lines = node.textContent.slice(at + 9).split('\n');
  node.replaceChildren(head, '\n\n첨부 파일:');
  for (const line of lines) {
    const path = line.replace(/^- /, '');
    const link = el('span', 'alink inmsg');
    link.title = path;
    link.append(fileIcon(fileName(path)), path);
    node.append(el('br'), link);
  }
  return node;
}
