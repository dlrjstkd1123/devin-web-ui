// 화면 나누기 (최대 4칸)
// ---------- 화면 분할 (2×2) ----------
const SLOTS = [1, 2, 3];
function paneOpen(slot) { return !$('pane' + slot).hidden; }
const anyPane = () => SLOTS.some(paneOpen);
function windowOf(slot) { return slot ? $('pane' + slot).contentWindow : window; }
const ratio = { x: 0.5, y: 0.5 };

// 왼쪽 열(0, 2)과 오른쪽 열(1, 3). 한 열에 하나뿐이면 세로를 다 쓴다.
function layout() {
  const right = paneOpen(1) || paneOpen(3);
  const bottom = paneOpen(2) || (paneOpen(1) && paneOpen(3));
  const tracks = (split, r) => (split ? `minmax(0,${r}fr) minmax(0,${1 - r}fr)` : 'minmax(0,1fr)');
  $('work').style.gridTemplateColumns = tracks(right, ratio.x);
  $('work').style.gridTemplateRows = tracks(bottom, ratio.y);
  const place = (node, column, row) => { node.style.gridColumn = column; node.style.gridRow = row; };
  place($('chatwrap'), '1', paneOpen(2) || !bottom ? '1' : '1 / -1');
  place($('pane1'), '2', paneOpen(3) || !bottom ? '1' : '1 / -1');
  place($('pane2'), '1', '2');
  place($('pane3'), '2', paneOpen(1) ? '2' : '1 / -1');
  $('vdiv').hidden = !right;
  $('vdiv').style.left = ratio.x * 100 + '%';
  $('hdiv').hidden = !bottom;
  $('hdiv').style.top = ratio.y * 100 + '%';
  $('hdiv').style.left = paneOpen(2) ? '0' : ratio.x * 100 + '%';
  $('hdiv').style.right = paneOpen(1) && paneOpen(3) ? '0' : (1 - ratio.x) * 100 + '%';
  document.body.classList.toggle('split', right);
  document.body.classList.toggle('rows', bottom);
}

// 파일 탭을 이 화면에서 빼면서, 저장 안 한 수정이 있으면 돌려준다
function takeFile(path) {
  const draft = drafts.get(path);
  drafts.delete(path);
  const list = openFiles();
  if (list.includes(path)) list.splice(list.indexOf(path), 1);
  if (path === openPath) closeFile();
  return draft && { text: draft.text, base: draft.base, version: draft.version };
}

// 보고 있던 탭이 옮겨 가면, 이 화면에 남은 것 중 바로 열 수 있는 것을 보여 준다
function showAny() {
  if (typeof termCur !== 'undefined' && termCur && !here(termCur.key)) termDetach();
  if (openPath && here('file:' + openPath)) return renderTabs();
  const current = listed.find((t) => t.sid === sid && here('talk:' + t.sid));
  closeFile();
  if (current) return;
  const file = openFiles().filter((path) => here('file:' + path)).at(-1);
  const talk = listed.find((t) => t.busy !== undefined && here('talk:' + t.sid) && !closedTalks().has(t.sid)); // 이미 불러온 대화만
  if (talk) return openSession(talk);
  view('');
  if (file) openFile(file);
}

function openIn(slot, item) {
  if (!slot) return openLeft(item);
  const pane = $('pane' + slot);
  if (paneOpen(slot) && pane.contentWindow.openInPane) return pane.contentWindow.openInPane(item);
  const target = item.file ? { file: item.file } : item.term ? { term: item.term.agent, ...(item.term.resume ? { resume: item.term.resume } : {}), ...(item.term.title ? { title: item.term.title } : {}) } : { sid: item.talk.sid };
  pane.src = '/?' + new URLSearchParams({ pane: slot, ws: workspace, ...target });
  pane.hidden = false;
}

// 칸을 닫고, 거기 있던 파일과 저장 안 한 수정을 본 화면으로 가져온다
function closePane(slot) {
  if (!paneOpen(slot)) return;
  const pane = $('pane' + slot);
  for (const [path, draft] of pane.contentWindow?.handDrafts?.() || []) drafts.set(path, { text: draft.text, base: draft.base, version: draft.version });
  for (const [key, at] of owner) {
    if (at !== slot) continue;
    owner.delete(key);
    if (key.startsWith('file:') && !openFiles().includes(key.slice(5))) openFiles().push(key.slice(5));
  }
  pane.hidden = true;
  pane.src = 'about:blank';
  layout();
  renderAll();
}
function closeAll() { SLOTS.forEach(closePane); }
function renderAll() { for (const slot of [0, ...SLOTS]) if (!slot || paneOpen(slot)) windowOf(slot)?.renderTabs?.(); }

function openLeft(item) {
  if (item.term) { closeFile(); return termStart(false, item.term); }
  termHide();
  if (item.file) return openFile(item.file);
  closeFile();
  return openSession(item.talk);
}

// 나누기 전에 왼쪽에 놓으면: 끌어온 탭이 왼쪽, 보고 있던 것(없으면 다른 탭)이 오른쪽
async function splitLeft(item) {
  const tabs = [
    openPath && { file: openPath },
    listed.find((t) => t.sid === sid) && { talk: listed.find((t) => t.sid === sid) },
    ...openFiles().slice().reverse().map((file) => ({ file })),
    ...listed.filter((t) => t.busy !== undefined).map((talk) => ({ talk })),
  ];
  const other = tabs.find((t) => t && keyOf(t) !== keyOf(item));
  await openLeft(item);
  if (other) moveTab(other, 1);
}

// 끌어 놓은 탭을 해당 칸으로 옮긴다
function moveTab(item, slot) {
  const key = keyOf(item);
  const from = slotOf(key);
  if (item.term && termCur?.key === key && slot !== from) termDetach(); // 돌고 있는 터미널은 그대로 두고 화면만 거둔다
  if (slot === from) return openIn(slot, item);
  if (item.file) {
    const draft = windowOf(from).takeFile(item.file);
    if (draft) window.handoff.set(item.file, draft);
  }
  if (slot) owner.set(key, slot);
  else owner.delete(key);
  if (!from) showAny(); // 본 화면에서 빠져나감
  openIn(slot, item);
  if (from) {
    if ([...owner.values()].includes(from)) windowOf(from).showAny();
    else closePane(from);
  }
  layout();
  renderAll();
}

function showDrop(visible) {
  $('drop').hidden = !visible;
  const pair = !anyPane();
  $('drop').classList.toggle('pair', pair);
  const labels = pair ? ['왼쪽', '오른쪽'] : ['왼쪽 위', '오른쪽 위', '왼쪽 아래', '오른쪽 아래'];
  labels.forEach((label, i) => { $('drop').children[i].textContent = label; });
  for (const zone of $('drop').children) zone.classList.remove('over');
}

// 분할된 화면에서 부모가 부르는 함수
function openInPane({ file, talk, term }) {
  if (term) { closeFile(); return termStart(false, term); }
  termHide();
  if (file) return openFile(file);
  closeFile();
  if (talk) openSession(talk);
}
function handDrafts() {
  const all = [...drafts];
  drafts.clear();
  return all;
}
// 저장한 파일이 다른 칸에도 열려 있으면 맞춰 준다
function refreshOthers() {
  for (const slot of [0, ...SLOTS]) if (slot !== SLOT && (!slot || main.paneOpen(slot))) main.windowOf(slot)?.refreshFiles?.();
}
