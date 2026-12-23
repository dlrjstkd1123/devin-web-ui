// 새 대화, 워크스페이스 버튼
$('start').onclick = () => startChat();
// 새 대화를 만들고 연다. 실패하면 null
async function startChat() {
  $('start').disabled = true;
  $('status').textContent = 'Devin 연결 중…';
  loading('start', 'Devin 에 연결하는 중…');
  const result = await post('newSession', { cwd: workspace }).finally(() => loading('start'));
  $('start').disabled = false;
  if (!result) { setState('대기 중'); return null; }
  if (PANE) { owner.set('talk:' + result.sid, SLOT); main.renderTabs(); }
  // 서버가 보낸 목록 알림으로 먼저 들어와 있을 수 있다
  if (!listed.some((t) => t.sid === result.sid)) listed.unshift({ sid: result.sid, cwd: folders[0], title: '새 대화' });
  view(result.sid);
  return result.sid;
}
$('workspace').onchange = () => switchWorkspace();
async function switchWorkspace() {
  closeAll();
  listed = [];
  folders = [];
  renderTree();
  view('');
  loading('ws', '워크스페이스를 불러오는 중…');
  await post('addWorkspace', { cwd: $('workspace').value }); // 연 것은 목록 맨 앞으로
  await loadOverview($('workspace').value).finally(() => loading('ws'));
}
// 첫 화면의 '최근 워크스페이스' 카드: 워크스페이스를 옮기고 그 대화를 연다
async function openRecent(item) {
  if (item.ws !== workspace) {
    $('workspace').value = item.ws;
    await switchWorkspace();
  }
  openSession(listed.find((t) => t.sid === item.sid) || item);
}
async function addWorkspace(pick) {
  $('addws').disabled = $('adddir').disabled = true;
  $('addbox').querySelector('.fhead').disabled = true;
  const result = await post('addWorkspace', { pick });
  $('addws').disabled = $('adddir').disabled = false;
  $('addbox').querySelector('.fhead').disabled = false;
  if (!result || result.cancelled) return;
  view('');
  await loadOverview(result.cwd);
}
// 새 워크스페이스: 폴더를 여러 개 담아 .code-workspace 로 저장하고 바로 연다
let newFolders = [];
function renderNewFolders() {
  $('wslist').replaceChildren(...newFolders.map((dir) => {
    const row = el('div', 'wsrow');
    const remove = el('button', '', '✕');
    remove.type = 'button';
    remove.title = '목록에서 빼기';
    remove.onclick = () => { newFolders = newFolders.filter((f) => f !== dir); renderNewFolders(); };
    row.append(el('b', '', dir.split(/[\\/]/).filter(Boolean).at(-1) || dir), el('span', '', dir), remove);
    return row;
  }));
  if (!newFolders.length) $('wslist').append(el('p', 'wsempty', '"폴더 추가" 를 눌러 함께 쓸 폴더를 하나씩 담아 주세요.'));
  $('wssave').disabled = !newFolders.length;
}
const wsSay = (text, bad) => { $('wsmsg').textContent = text || ''; $('wsmsg').classList.toggle('bad', Boolean(bad)); };
// 선택 창이 떠 있는 동안에는 다시 누르지 못하게 한다. 실패한 이유는 팝업 뒤의 채팅창이 아니라 팝업 안에 보여 준다
async function whilePicking(work) {
  $('wsadd').disabled = $('wssave').disabled = true;
  wsSay('Windows 선택 창이 열립니다. 안 보이면 작업 표시줄을 확인해 주세요.');
  try {
    await work();
    wsSay('');
  } catch (error) {
    wsSay(error.message, true);
  } finally {
    $('wsadd').disabled = false;
    $('wssave').disabled = !newFolders.length;
  }
}
$('newws').onclick = () => { newFolders = []; wsSay(''); renderNewFolders(); $('wsmodal').showModal(); };
$('wsclose').onclick = () => $('wsmodal').close();
$('wsadd').onclick = () => whilePicking(async () => {
  const picked = (await erdCall('/api/pickFolder', {})).path;
  if (picked && !newFolders.some((f) => f.toLowerCase() === picked.toLowerCase())) newFolders.push(picked);
  renderNewFolders();
});
$('wssave').onclick = () => whilePicking(async () => {
  const result = await erdCall('/api/createWorkspace', { folders: newFolders });
  if (result.cancelled) return;
  $('wsmodal').close();
  view('');
  await loadOverview(result.cwd);
});
$('mcpfile').onclick = async () => {
  const file = await post('mcpFile');
  if (file) openFile(file.path);
};
$('addws').onclick = () => addWorkspace('file');
$('adddir').onclick = () => addWorkspace('folder');
$('filter').oninput = renderSkills;
// 헤더의 다른 버튼처럼 아이콘을 붙인다
ICONS.wsadd = '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>';
ICONS.folderadd = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 11v5M9.5 13.5h5"/>';
$('addws').replaceChildren(icon('wsadd'), '워크스페이스 추가');
$('adddir').replaceChildren(icon('folderadd'), '폴더 추가');
ICONS.wsnew = '<path d="M8 8V6a2 2 0 0 1 2-2h3l2 2h4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-2M3 10a2 2 0 0 1 2-2h3l2 2h4a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>';
$('newws').replaceChildren(icon('wsnew'), '새 워크스페이스');
// 위쪽 바에서는 세 버튼을 '＋ 추가' 메뉴 하나로 모은다 (실제 동작은 위의 숨겨 둔 버튼이 한다)
(() => {
  const head = el('button', 'fhead');
  head.type = 'button';
  head.title = '워크스페이스나 폴더를 추가합니다';
  head.setAttribute('aria-expanded', 'false');
  head.append(icon('wsadd'), el('span', 'addlabel', '추가'));
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  menu.append(el('small', '', '추가'), ...[
    ['addws', '워크스페이스 추가', '.code-workspace 파일을 골라 엽니다'],
    ['adddir', '폴더 추가', '폴더 하나를 골라 엽니다'],
    ['newws', '새 워크스페이스', '폴더 여러 개를 모아 새로 저장합니다'],
  ].map(([id, name, hint]) => {
    const item = el('button', '', name);
    item.type = 'button';
    item.title = hint; // 설명은 마우스를 올렸을 때만 보인다
    item.onclick = () => { closeMenus(); $(id).click(); };
    return item;
  }));
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
  };
  $('addbox').replaceChildren(head, menu);
})();
