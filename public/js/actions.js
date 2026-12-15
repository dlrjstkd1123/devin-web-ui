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
  const result = await post('addWorkspace', { pick });
  $('addws').disabled = $('adddir').disabled = false;
  if (!result || result.cancelled) return;
  view('');
  await loadOverview(result.cwd);
}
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
