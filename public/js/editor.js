// 파일 탐색기와 편집기
// ---------- 파일 탐색기와 코드 보기 ----------
const expanded = new Set(); // 펼친 폴더
const listings = new Map(); // 폴더 -> 목록
let openPath = '';

async function readPath(kind, target) {
  const res = await fetch(`/${kind}?ws=${encodeURIComponent(workspace)}&path=${encodeURIComponent(target)}`, { headers: { 'x-devin-ui': '1' } }).catch(() => null);
  return res ? res.json().catch(() => ({ error: '읽지 못했습니다.' })) : { error: 'UI 서버에 연결할 수 없습니다.' };
}

async function toggleFolder(dir) {
  const inside = () => [...$('tree').children].filter((n) => n.dataset.path?.startsWith(dir) && /^[\\/]/.test(n.dataset.path.slice(dir.length)));
  if (expanded.has(dir)) {
    for (const node of inside()) node.classList.add('rollup');
    cascade(inside(), false);
    await new Promise((done) => setTimeout(done, 180)); // 말려 올라간 뒤에 지운다
    expanded.delete(dir);
    return renderTree();
  }
  expanded.add(dir);
  listings.set(dir, await readPath('tree', dir));
  renderTree();
  for (const node of inside()) node.classList.add('unroll');
  cascade(inside());
}

function renderTree() {
  if ($('tree').hidden) return;
  const changed = new Set(changes.map((c) => c.file.toLowerCase()));
  const unsaved = (path) => (drafts.has(path) ? ' ✎' : '');
  const rows = [];
  const add = (entry, depth, root) => {
    const open = expanded.has(entry.path);
    const node = el('button', 'node' + (root ? ' root' : '') + (entry.path === openPath ? ' open' : '') + (changed.has(entry.path.toLowerCase()) ? ' changed' : ''));
    node.dataset.path = entry.path;
    node.type = 'button';
    node.title = entry.path;
    node.style.paddingLeft = 6 + depth * 12 + 'px';
    node.append(el('i', '', entry.dir ? (open ? '▾' : '▸') : ''), entry.dir ? icon('folder') : fileIcon(entry.name), entry.name + (changed.has(entry.path.toLowerCase()) ? ' ●' : '') + unsaved(entry.path));
    node.onclick = () => (entry.dir ? toggleFolder(entry.path) : openFile(entry.path));
    rows.push(node);
    if (!entry.dir || !open) return;
    const listing = listings.get(entry.path);
    for (const child of listing?.entries || []) add(child, depth + 1);
    const note = listing?.error || (listing?.more ? `… ${listing.more}개 더 있음` : '');
    if (note) rows.push(el('small', 'node', note));
  };
  for (const folder of folders) add({ name: folder.split(/[\\/]/).at(-1), path: folder, dir: true }, 0, true);
  $('tree').replaceChildren(...rows);
}

// 색상 강조: 주석·문자열·키워드 등을 정규식 한 벌로 나눈다
const WORDS = {
  code: 'abstract as assert async await boolean break byte case catch char class const continue def default delete do double else enum export extends false final finally float for from fun function go if implements import in instanceof int interface is let long new null of package private protected public return short static super switch synchronized this throw throws transient true try type typeof undefined val var void volatile when while with yield record',
  sql: 'add all alter and as asc between by case cast coalesce column commit concat constraint count create cross database date decimal default delete desc distinct drop else end exists foreign from full function group having if ifnull in index inner insert integer into is join key left like limit max merge min not now null nvl on or order outer primary procedure references replace right rollback rownum select set substr sum table then to_char to_date trigger truncate union unique update values varchar varchar2 view when where with',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  shell: 'echo if then else elif fi for do done while case esac function return export local set true false null yes no on off',
};
const string = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`;
const number = '\\b(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?[fLd]?)\\b';
const words = (list) => `\\b(?:${list.split(' ').join('|')})\\b`;

function rulesFor(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  const slash = '//[^\\n]*|/\\*[\\s\\S]*?\\*/';
  const xml = [['c', '<!--[\\s\\S]*?-->'], ['t', '</?[A-Za-z][\\w.:-]*|/?>'], ['a', '\\b[A-Za-z_:@][\\w.:-]*(?==["\'])']];
  if (['xml', 'html', 'htm', 'jsp', 'svg'].includes(ext)) {
    // MyBatis 매퍼와 JSP 는 안에 SQL·스크립트가 섞여 있다
    const extra = /<mapper\b/.test(text) ? [['k', words(WORDS.sql)], ['m', '[#$]\\{[^}\\n]*\\}']] : ext === 'jsp' || ext.startsWith('htm') ? [['c', slash], ['k', words(WORDS.code)]] : [];
    return { flags: /<mapper\b/.test(text) ? 'gi' : 'g', rules: [...xml, ['s', string], ...extra, ['n', number]] };
  }
  if (ext === 'sql') return { flags: 'gi', rules: [['c', '--[^\\n]*|/\\*[\\s\\S]*?\\*/'], ['s', string], ['k', words(WORDS.sql)], ['n', number]] };
  if (ext === 'py') return { flags: 'g', rules: [['c', '#[^\\n]*'], ['s', '"""[\\s\\S]*?"""|' + string], ['m', '@\\w+'], ['k', words(WORDS.python)], ['n', number], ['f', '\\b[A-Za-z_]\\w*(?=\\()']] };
  if (['yml', 'yaml', 'properties', 'sh', 'conf', 'ini', 'toml', 'env', 'gitignore'].includes(ext)) return { flags: 'gm', rules: [['c', '^\\s*#[^\\n]*|\\s#[^\\n]*'], ['s', string], ['a', '^\\s*[\\w.-]+(?=\\s*[:=])'], ['k', words(WORDS.shell)], ['n', number]] };
  if (['cmd', 'bat', 'ps1'].includes(ext)) return { flags: 'gmi', rules: [['c', '^\\s*(?:rem\\b|::|#)[^\\n]*'], ['s', string], ['m', '%\\w+%|\\$\\w+'], ['k', words(WORDS.shell + ' goto call exit')], ['n', number]] };
  if (ext === 'md') return { flags: 'gm', rules: [['k', '^#{1,6} [^\\n]*'], ['s', '```[\\s\\S]*?```|`[^`\\n]+`'], ['t', '\\*\\*[^*\\n]+\\*\\*']] };
  if (ext === 'json') return { flags: 'g', rules: [['a', '"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:)'], ['s', string], ['k', words('true false null')], ['n', number]] };
  if (['js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'java', 'kt', 'c', 'h', 'cpp', 'cs', 'go', 'gradle', 'css', 'scss', 'less', 'vue'].includes(ext)) {
    const style = ['css', 'scss', 'less'].includes(ext);
    const code = [['c', style ? '/\\*[\\s\\S]*?\\*/' : slash], ['s', string + '|`(?:\\\\.|[^`\\\\])*`'], ['m', '@[\\w-]+'], ...(style ? [['a', '[\\w-]+(?=\\s*:)']] : [['k', words(WORDS.code)], ['t', '\\b[A-Z][A-Za-z0-9_]*\\b'], ['f', '\\b[A-Za-z_$][\\w$]*(?=\\()']]), ['n', number]];
    return { flags: 'g', rules: ext === 'vue' ? [...xml, ...code] : code };
  }
  return null;
}

function highlight(name, text) {
  const out = document.createDocumentFragment();
  const lang = text.length <= 200000 && rulesFor(name, text);
  if (lang) {
    const pattern = new RegExp(lang.rules.map(([, source]) => '(' + source + ')').join('|'), lang.flags);
    let last = 0;
    for (const m of text.matchAll(pattern)) {
      if (!m[0]) continue;
      const group = m.findIndex((v, i) => i && v !== undefined);
      out.append(text.slice(last, m.index), el('span', 'tk-' + lang.rules[group - 1][0], m[0]));
      last = m.index + m[0].length;
    }
    out.append(text.slice(last));
  } else out.append(text);
  return out;
}

const drafts = new Map(); // 저장하지 않은 수정: 경로 -> { text, base, version }
let opened = null; // 열어 둔 파일: { path, base, version, editable }

function paintCode() {
  const text = $('editor').value;
  // 마지막 빈 줄에도 커서가 놓이도록 한 칸을 덧붙인다
  $('source').replaceChildren(highlight($('viewername').textContent, text), ' ');
  const lines = text.split('\n').length;
  if ($('numbers').childElementCount !== lines) $('numbers').textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  matchBrace();
}

function showSaveState(note) {
  const dirty = Boolean(opened) && drafts.has(opened.path);
  $('savefile').disabled = !dirty;
  $('revertfile').hidden = !dirty;
  $('overwrite').hidden = note !== 'conflict';
  $('viewerstate').textContent = note === 'conflict' ? '⚠ 디스크의 파일이 그 사이 바뀌었습니다' : note || (dirty ? '● 저장 안 됨' : '');
}

async function openFile(target) {
  if (!PANE && owner.has('file:' + target)) return windowOf(owner.get('file:' + target)).openFile?.(target);
  if (main.handoff.has(target)) {
    drafts.set(target, main.handoff.get(target));
    main.handoff.delete(target);
  }
  const same = opened?.path === target;
  const scroll = same ? [$('code').scrollTop, $('code').scrollLeft] : [0, 0];
  openPath = target;
  const data = await readPath('file', target);
  if (openPath !== target) return;
  const readable = data.text !== undefined;
  const disk = readable ? data.text.replace(/\r\n/g, '\n') : data.error || data.note;
  const draft = drafts.get(target);
  if (readable && !openFiles().includes(target)) openFiles().push(target);
  opened = { path: target, base: draft?.base ?? disk, version: draft?.version ?? data.version, editable: readable && data.encoding === 'UTF-8' };
  $('viewername').textContent = target.split(/[\\/]/).at(-1);
  $('viewerinfo').textContent = [data.encoding, data.encoding === 'EUC-KR' ? '보기 전용' : '', target].filter(Boolean).join(' · ');
  $('viewerinfo').title = target;
  $('viewer').hidden = false;
  document.body.classList.add('viewing');
  $('stage').hidden = true;
  const value = draft ? draft.text : disk;
  // 입력 중에 다시 읽은 경우 커서가 튀지 않게 내용이 다를 때만 바꾼다
  if (!same || $('editor').value !== value) $('editor').value = value;
  $('editor').readOnly = !opened.editable;
  paintCode();
  showSaveState(draft && data.version !== draft.version ? 'conflict' : '');
  [$('code').scrollTop, $('code').scrollLeft] = scroll;
  renderTree();
  renderTabs();
}

function closeFile() {
  openPath = '';
  opened = null;
  $('viewer').hidden = true;
  document.body.classList.remove('viewing');
  $('stage').hidden = false;
  renderTree();
  renderTabs();
}

function edited() {
  if (!opened?.editable) return;
  const text = $('editor').value;
  const had = drafts.has(opened.path);
  if (text === opened.base) drafts.delete(opened.path);
  else drafts.set(opened.path, { text, base: opened.base, version: opened.version });
  paintCode();
  showSaveState();
  if (had !== drafts.has(opened.path)) { renderTree(); renderTabs(); }
}

async function saveFile(force) {
  if (!opened || !drafts.has(opened.path)) return;
  const { path, version } = opened;
  const text = $('editor').value;
  const res = await fetch('/api/saveFile', { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: JSON.stringify({ ws: workspace, path, text, version, force }) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok) return showSaveState('⚠ 저장 실패: ' + (data.error || 'UI 서버에 연결할 수 없습니다.'));
  if (data.conflict) return showSaveState('conflict');
  drafts.delete(path);
  if (opened?.path !== path) return;
  Object.assign(opened, { base: text, version: data.version });
  edited(); // 저장하는 사이에 더 입력했으면 다시 '저장 안 됨' 이 된다
  if (!drafts.has(path)) showSaveState('저장됨');
  renderTree();
  renderTabs();
  refreshOthers();
}

// Devin 이 파일을 바꾸면 열어 둔 화면과 펼친 폴더를 다시 읽는다
async function refreshFiles() {
  if (!$('tree').hidden) for (const dir of expanded) listings.set(dir, await readPath('tree', dir));
  if (openPath) await openFile(openPath);
  else renderTree();
}

function showSide(files) {
  $('tree').hidden = !files;
  $('tools').hidden = files;
  $('tabfiles').classList.toggle('on', files);
  $('tabtools').classList.toggle('on', !files);
  remember('side', files ? 'files' : 'tools');
  if (files) { renderTree(); Promise.resolve(refreshFiles()).then(() => cascade($('tree').children)); }
  else cascade(document.querySelectorAll('#dbadd, #mcpfile, #mcp > *, #list .group, #list .gbody:not(.closed) > *'));
}

// 괄호 짝 표시: 커서 옆(또는 고른) 괄호와 그 짝을 칠하고, 몇 행인지 알려 준다
const BRACES = { '{': '}', '(': ')', '[': ']' };
const CLOSERS = Object.fromEntries(Object.entries(BRACES).map(([open, close]) => [close, open]));

// 짝의 위치. 문자열·주석 속 괄호(skip)는 세지 않는다. 짝이 없으면 -1
function partner(text, at, skip) {
  const open = text[at];
  const step = BRACES[open] ? 1 : -1;
  const close = BRACES[open] || CLOSERS[open];
  for (let i = at, depth = 0; i >= 0 && i < text.length; i += step) {
    if (skip(i)) continue;
    if (text[i] === open) depth++;
    else if (text[i] === close && !--depth) return i;
  }
  return -1;
}

function matchBrace() {
  CSS.highlights?.delete('brace');
  CSS.highlights?.delete('brace-alone');
  $('bracehint').textContent = '';
  const box = $('editor');
  if (!CSS.highlights || $('viewer').hidden) return;
  const text = box.value;
  const isBrace = (i) => Boolean(BRACES[text[i]] || CLOSERS[text[i]]);
  const caret = box.selectionStart;
  const at = isBrace(caret) ? caret : box.selectionEnd === caret && isBrace(caret - 1) ? caret - 1 : -1;
  if (at < 0) return;
  // 색칠해 둔 글자 조각의 시작 위치를 모아, 글자 위치를 화면의 범위로 바꾼다
  const parts = [];
  const walk = document.createTreeWalker($('source'), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(), start = 0; node; start += node.length, node = walk.nextNode()) parts.push({ node, start });
  const find = (i) => {
    let low = 0, high = parts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (parts[mid].start <= i) low = mid; else high = mid - 1; }
    return parts[low];
  };
  const quiet = (i) => find(i).node.parentElement.matches('.tk-c, .tk-s');
  if (quiet(at)) return;
  const range = (i) => {
    const { node, start } = find(i);
    const r = new Range();
    r.setStart(node, i - start);
    r.setEnd(node, i - start + 1);
    return r;
  };
  const other = partner(text, at, quiet);
  if (other < 0) {
    CSS.highlights.set('brace-alone', new Highlight(range(at)));
    $('bracehint').textContent = `${text[at]} 의 짝이 없습니다`;
    return;
  }
  CSS.highlights.set('brace', new Highlight(range(at), range(other)));
  const line = (i) => text.slice(0, i).split('\n').length;
  const [first, last] = [at, other].sort((a, b) => a - b);
  $('bracehint').textContent = `${text[first]} ${line(first)}행 ↔ ${text[last]} ${line(last)}행`;
}
document.addEventListener('selectionchange', () => { if (document.activeElement === $('editor')) matchBrace(); });
