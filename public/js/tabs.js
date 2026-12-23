// 대화·파일 탭
const fileTabs = new Map(); // 워크스페이스 -> 열어 둔 파일 경로들
const openFiles = () => {
  if (!fileTabs.has(workspace)) fileTabs.set(workspace, []);
  return fileTabs.get(workspace);
};
const fileName = (path) => path.split(/[\\/]/).at(-1);

// 트리나 변경 목록에서 고르면 그 파일 탭을 맨 앞으로 (탭 자체를 누를 때는 순서를 두지 않는다)
function pickFile(path) {
  const list = openFiles();
  const at = list.indexOf(path);
  if (at >= 0) list.push(...list.splice(at, 1));
  $('tabs').scrollLeft = 0;
  return openFile(path);
}

function tabAction(text, title, run) {
  const node = el('span', 'act', text);
  node.title = title;
  node.onclick = (e) => { e.stopPropagation(); run(); };
  return node;
}

// 한 탭은 네 칸 중 한 곳에만 있다. 본 화면(0)이 아닌 칸에 있는 것만 적어 둔다.
const main = PANE ? window.parent : window;
if (!PANE) { window.owner = new Map(); window.handoff = new Map(); window.dragItem = null; window.termList = new Map(); }
const owner = main.owner;
// Claude · Codex 터미널 탭. 목록은 본 화면이 갖고, 나눠 띄운 화면도 같은 것을 본다
const termKey = (t) => 'term:' + t.agent + ':' + (t.resume || 'new');
const termsOf = () => {
  if (!main.termList.has(workspace)) main.termList.set(workspace, []);
  return main.termList.get(workspace);
};
function addTermTab(opts) {
  const list = termsOf();
  if (!list.some((t) => termKey(t) === termKey(opts))) list.push({ agent: opts.agent, resume: opts.resume, title: opts.title, startedAt: Date.now() });
  main.renderAll?.();
}
const keyOf = (item) => (item.file ? 'file:' + item.file : item.term ? termKey(item.term) : 'talk:' + item.talk.sid);
const slotOf = (key) => owner.get(key) || 0;
const here = (key) => slotOf(key) === SLOT; // 이 화면에 속한 탭인지

function makeDraggable(tab, item) {
  tab.draggable = true;
  tab.ondragstart = (e) => {
    main.dragItem = item;
    e.dataTransfer.setData('text/plain', tab.textContent);
    // 끌기를 시작하는 순간 화면을 바꾸면 Chrome 이 끌기를 취소하므로 한 박자 늦춘다
    setTimeout(() => main.showDrop(true));
  };
  tab.ondragend = () => main.showDrop(false);
}

// 닫은 대화는 지우지 않고 탭에서만 뺀다. '닫은 대화' 에서 다시 연다
const closedTalks = () => new Set(JSON.parse(localStorage.getItem('closedTalks') || '[]'));
function setClosed(id, closed) {
  const set = closedTalks();
  closed ? set.add(id) : set.delete(id);
  localStorage.setItem('closedTalks', JSON.stringify([...set]));
  main.renderAll(); // 나눠 띄운 화면의 탭도 함께
  main.renderTalks?.(true); // 왼쪽 대화 목록에서도 함께
}
function closeTalk(t) {
  setClosed(t.sid, true);
  if (t.sid === sid) view('');
}
function reopenMenu(button, talks) {
  $('closedmenu')?.remove();
  const menu = el('div', 'fmenu');
  menu.id = 'closedmenu';
  menu.popover = 'auto';
  menu.append(el('small', '', '닫은 대화'), ...talks.map((t) => {
    const item = el('button', '', t.title);
    item.type = 'button';
    item.title = t.title;
    item.onclick = () => { menu.hidePopover(); setClosed(t.sid, false); closeFile(); openSession(t); };
    return item;
  }));
  document.body.append(menu);
  menu.showPopover();
  const box = button.getBoundingClientRect();
  menu.style.top = box.bottom + 6 + 'px';
  menu.style.left = Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8)) + 'px';
}

// 터미널 탭을 닫으면 터미널도 끈다 (대화는 파일에 남아 있어 다시 이어갈 수 있다)
// Devin CLI 터미널은 한 번에 하나이고, 끄면(채팅으로 돌아가면) 탭도 없어진다
function dropDevinTab() {
  const list = termsOf(), at = list.findIndex((t) => t.agent === 'devin');
  if (at >= 0) list.splice(at, 1);
  main.renderAll?.();
}
async function closeTermTab(t) {
  if (t.agent === 'devin') return void termHide();
  const key = termKey(t);
  await termCall('termKill', { cwd: workspace, agent: t.agent, resume: t.resume });
  main.forgetTerm?.(t).then(() => main.renderTalks?.(true)); // 탭을 끄면 왼쪽 목록에서도 사라진다
  const list = termsOf();
  if (list.includes(t)) list.splice(list.indexOf(t), 1);
  if (termCur?.key === key) termDetach();
  const slot = slotOf(key);
  owner.delete(key);
  if (slot && ![...owner.values()].includes(slot)) return setTimeout(() => main.closePane(slot)); // 그 칸에 남은 탭이 없으면 칸을 닫는다
  if (PANE) showAny();
  main.renderAll();
}

// 대화·파일 탭을 누르면 위에 덮인 터미널은 걷는다 (터미널은 계속 돌아간다)
$('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (tab && !tab.classList.contains('term') && !tab.classList.contains('reopen')) termHide?.();
}, true);

function renderTabs() {
  const closed = closedTalks();
  const termOn = !$('terminal').hidden;
  // 작업 중이거나 승인을 기다리는 대화는 닫아 둔 것이어도 보여준다
  const mine = listed.filter((t) => here('talk:' + t.sid));
  const hiddenTalks = mine.filter((t) => closed.has(t.sid) && !t.busy && !t.waiting);
  const talks = mine.filter((t) => !hiddenTalks.includes(t)).map((t) => {
    const tab = el('button', 'tab talk' + (t.sid === sid && !openPath && !termOn ? ' on' : '') + (t.waiting ? ' waiting' : t.busy ? ' busy' : ''));
    const name = el('span', 'name');
    name.append(icon(t.locked ? 'lock' : 'chat'), t.title);
    tab.append(name);
    if (!t.busy && !t.waiting) tab.append(tabAction('✕', '탭에서 닫기 (대화는 지워지지 않습니다)', () => closeTalk(t)));
    tab.type = 'button';
    tab.title = t.locked ? t.title + '\n다른 곳(Devin IDE 등)에서 열려 있습니다. 그쪽을 닫은 뒤 눌러 주세요.' : t.title + '\n끌어서 화면 옆에 놓으면 나눠 볼 수 있습니다.';
    tab.onclick = () => { closeFile(); openSession(t); };
    makeDraggable(tab, { talk: t });
    return tab;
  });
  const fileRow = openFiles().filter((path) => here('file:' + path)).reverse().map((path) => {
    const tab = el('button', 'tab file' + (path === openPath && !termOn ? ' on' : ''));
    tab.append(fileIcon(fileName(path)), el('span', 'fname', fileName(path)), drafts.has(path) ? '✎' : '');
    tab.type = 'button';
    tab.title = path + '\n끌어서 화면 옆에 놓으면 나눠 볼 수 있습니다.';
    tab.onclick = () => openFile(path);
    makeDraggable(tab, { file: path });
    tab.append(tabAction('✕', '닫기', () => closeTab(path)));
    return tab;
  });
  const termRow = termsOf().filter((t) => here(termKey(t))).map((t) => {
    const tab = el('button', 'tab term' + (termOn && termCur?.key === termKey(t) ? ' on' : ''));
    const name = el('span', 'name');
    name.append(icon('terminal'), AGENT_NAME[t.agent] + (t.title ? ' · ' + t.title.slice(0, 16) : ''));
    tab.append(name, tabAction('✕', '터미널 끄기 (대화는 지워지지 않고 대화 탭에서 다시 이어갈 수 있습니다)', () => closeTermTab(t)));
    tab.type = 'button';
    tab.title = '터미널 · 끌어서 화면 옆에 놓으면 나눠 볼 수 있습니다.';
    tab.onclick = () => termStart(false, { agent: t.agent, resume: t.resume, title: t.title });
    if (t.agent !== 'devin') makeDraggable(tab, { term: t }); // Devin CLI 는 채팅과 대화를 주고받으므로 나눠 띄우지 않는다
    return tab;
  });
  const add = el('button', 'tab', '＋ 새 대화');
  add.type = 'button';
  add.onclick = () => { closeFile(); $('start').click(); };
  if (fileRow.length) talks[0]?.classList.add('first-file'); // 파일 탭과 대화 탭 사이를 띄운다
  const nodes = [add, ...fileRow, ...termRow, ...talks];
  if (hiddenTalks.length) {
    const reopen = el('button', 'tab reopen', `⌄ 닫은 대화 ${hiddenTalks.length}`);
    reopen.type = 'button';
    reopen.onclick = () => reopenMenu(reopen, hiddenTalks);
    nodes.push(reopen);
  }
  if (!PANE && anyPane()) {
    const split = el('button', 'on', '✕ 분할 닫기');
    split.id = 'splitbtn';
    split.type = 'button';
    split.onclick = closeAll;
    nodes.push(split);
  }
  $('tabs').replaceChildren(...nodes);
}

function closeTab(path) {
  // 저장하지 않은 수정은 버리지 않는다
  if (drafts.has(path)) return openFile(path).then(() => showSaveState('⚠ 저장하거나 되돌린 뒤 닫아 주세요'));
  takeFile(path);
  if (!PANE) return renderTabs();
  owner.delete('file:' + path);
  if (![...owner.values()].includes(SLOT)) return setTimeout(() => main.closePane(SLOT)); // 이 화면을 없애므로 실행이 끝난 뒤에
  showAny();
}
