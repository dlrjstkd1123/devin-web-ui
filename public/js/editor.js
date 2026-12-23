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
    cascade(inside(), false, true);
    await new Promise((done) => setTimeout(done, 100)); // 말려 올라간 뒤에 지운다
    expanded.delete(dir);
    return renderTree();
  }
  expanded.add(dir);
  listings.set(dir, await readPath('tree', dir));
  renderTree();
  for (const node of inside()) node.classList.add('unroll');
  cascade(inside(), true, true);
}

function renderTree() {
  renderGit();
  if ($('tree').hidden) return;
  const changed = new Set(changes.map((c) => c.file.toLowerCase()));
  const unsaved = (path) => (drafts.has(path) ? ' ✎' : '');
  const rows = [];
  const add = (entry, depth, root) => {
    const open = expanded.has(entry.path);
    const node = el('button', 'node' + (root ? ' root' : '') + (entry.path === openPath ? ' open' : '') + (changed.has(entry.path.toLowerCase()) ? ' changed' : '') + gitClass(entry));
    node.dataset.path = entry.path;
    node.type = 'button';
    node.draggable = true;
    node.title = entry.path;
    node.style.paddingLeft = 6 + depth * 12 + 'px';
    node.append(el('i', '', entry.dir ? (open ? '▾' : '▸') : ''), entry.dir ? icon('folder') : fileIcon(entry.name), entry.name + (changed.has(entry.path.toLowerCase()) ? ' ●' : '') + unsaved(entry.path));
    node.onclick = () => (entry.dir ? toggleFolder(entry.path) : pickFile(entry.path));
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

const drafts = new Map(); // 저장하지 않은 수정: 경로 -> { text, base, version }
let opened = null; // 열어 둔 파일: { path, base, version, editable }

// 줄마다 따로 담아 두고 바뀐 줄만 다시 그린다. 큰 파일에서 글자를 칠 때 느려지지 않게
function paintLines(name, text) {
  const source = $('source');
  for (const mark of source.querySelectorAll('.mc')) mark.remove(); // 여러 곳 편집의 커서 표시
  const unit = indentUnit(text);
  const tokens = tokenLines(name, text);
  const keys = tokens.map((parts, i) => unit + (i === tokens.length - 1 ? '$' : ' ') + parts.map(([piece, kind]) => (kind || '') + '\u0001' + piece).join('\u0002'));
  const old = source.children;
  if (old[0]?.className !== 'cl') source.replaceChildren();
  let head = 0, tail = 0;
  while (head < old.length && head < keys.length && old[head].key === keys[head]) head++;
  while (tail < old.length - head && tail < keys.length - head && old[old.length - 1 - tail].key === keys[keys.length - 1 - tail]) tail++;
  for (let i = old.length - tail - 1; i >= head; i--) old[i].remove();
  const fresh = document.createDocumentFragment();
  for (let i = head; i < keys.length - tail; i++) {
    const line = el('span', 'cl');
    line.key = keys[i];
    // 마지막 빈 줄에도 커서가 놓이도록 한 칸을 덧붙인다
    line.append(...lineNodes(tokens[i], unit), i === keys.length - 1 ? ' ' : '\n');
    fresh.append(line);
  }
  source.insertBefore(fresh, old[head] || null);
  // 안 보이는 줄은 배치를 건너뛰므로 가로 폭은 가장 긴 줄로 직접 정한다 (한글·한자는 두 칸)
  let longest = 0;
  for (const line of text.split('\n')) longest = Math.max(longest, line.replace(/\t/g, '    ').replace(/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7a3\uff00-\uff60]/g, '··').length);
  source.style.minWidth = `calc(${longest}ch + 48px)`;
}

function paintCode() {
  const text = $('editor').value;
  paintLines($('viewername').textContent, text);
  const lines = text.split('\n').length;
  $('numbers').textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  paintGutter();
  matchBrace();
  refreshFind(true);
}

function showSaveState(note) {
  const dirty = Boolean(opened) && drafts.has(opened.path);
  $('savefile').disabled = !dirty;
  $('revertfile').hidden = !dirty;
  $('overwrite').hidden = note !== 'conflict';
  setText($('viewerstate'), note === 'conflict' ? '⚠ 디스크의 파일이 그 사이 바뀌었습니다' : note || (dirty ? '● 저장 안 됨' : ''));
}

const isImage = (path) => /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(path);

// 그림 파일은 글자 대신 그림으로. 누르면 원래 크기와 화면 맞춤을 오간다
let imageUrl = '';
async function showImage(target) {
  const res = await fetch(`/image?ws=${encodeURIComponent(workspace)}&path=${encodeURIComponent(target)}`, { headers: { 'x-devin-ui': '1' } }).catch(() => null);
  const blob = res?.ok ? await res.blob() : null;
  if (openPath !== target) return;
  URL.revokeObjectURL(imageUrl);
  if (!blob) return $('imageview').replaceChildren(el('small', '', '그림을 읽지 못했습니다.'));
  imageUrl = URL.createObjectURL(blob);
  const img = el('img');
  img.alt = target.split(/[\\/]/).at(-1);
  img.title = '누르면 원래 크기로 봅니다';
  img.onload = () => { if (openPath === target) $('viewerinfo').textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${Math.ceil(blob.size / 1024)}KB · ${target}`; };
  img.onclick = () => img.classList.toggle('full');
  img.src = imageUrl;
  $('imageview').replaceChildren(img);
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
  const image = isImage(target) && !data.error;
  const readable = data.text !== undefined;
  const disk = image ? '' : readable ? data.text.replace(/\r\n/g, '\n') : data.error || data.note;
  const draft = drafts.get(target);
  if ((readable || image) && !openFiles().includes(target)) openFiles().push(target);
  if (readable || image) rememberRecent?.(target);
  opened = { path: target, base: draft?.base ?? disk, version: draft?.version ?? data.version, editable: readable && !image && data.encoding === 'UTF-8', readable, image };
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
  $('imageview').hidden = !image;
  $('code').hidden = image || (showingDiff && head.path === target);
  if (image) showImage(target);
  showSaveState(draft && data.version !== draft.version ? 'conflict' : '');
  [$('code').scrollTop, $('code').scrollLeft] = scroll;
  renderTree();
  renderTabs();
  if (head.path !== target) toggleDiff(false);
  loadHead();
  loadGit();
}

function closeFile() {
  openPath = '';
  opened = null;
  toggleDiff(false);
  $('viewer').hidden = true;
  refreshFind(false);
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

function showSide(side) {
  $('tree').hidden = side !== 'files';
  $('tools').hidden = side !== 'tools';
  $('gitpanel').hidden = side !== 'git';
  for (const name of ['files', 'tools', 'git']) $('tab' + name).classList.toggle('on', name === side);
  remember('side', side);
  if (side === 'files') { renderTree(); loadGit(); Promise.resolve(refreshFiles()).then(() => cascade($('tree').children)); }
  else if (side === 'git') { renderGit(); loadGit(); }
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
  const quiet = (i) => find(i).node.parentElement.matches('.tk-c, .tk-d, .tk-s, .tk-o');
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
