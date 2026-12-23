// 워크스페이스·대화 불러오기, 로딩 표시
let overviewSeq = 0; // 늦게 도착한 이전 워크스페이스의 응답은 버린다
async function loadOverview(cwd) {
  const seq = ++overviewSeq;
  const data = await fetch('/overview?cwd=' + encodeURIComponent(cwd || '')).then((r) => r.json()).catch(() => null);
  if (seq !== overviewSeq || !data?.workspaces) return;
  workspace = data.current;
  remember('workspace', workspace);
  listed = data.sessions;
  recents = data.recent || [];
  const chosen = data.workspaces.find((w) => w.id === workspace);
  folders = chosen.folders;
  renderTree();
  loadGit(); // '변경' 탭은 5초 확인을 기다리지 않고 바로 채운다
  $('workspace').replaceChildren(...data.workspaces.map((w) => new Option(w.name + (w.folders.length > 1 ? ` (폴더 ${w.folders.length})` : ''), w.id, false, w.id === workspace)));
  $('workspace').title = folders.join('\n');
  renderWorkspace();
  renderTabs();
  renderHome();
}

// 불러오는 이유가 하나라도 남아 있으면 로딩을 보여준다
const waits = new Map();
function loading(reason, text) {
  text ? waits.set(reason, text) : waits.delete(reason);
  const shown = [...waits.values()].at(-1);
  $('loadingtext').textContent = shown || '';
  $('loading').hidden = !shown;
  const stage = $('stage');
  const done = stage.classList.contains('waiting') && !shown;
  stage.classList.toggle('waiting', Boolean(shown));
  if (done) {
    for (const delay of [0, 300, 900]) setTimeout(() => scroll(stage), delay);
    stage.classList.add('enter');
    setTimeout(() => stage.classList.remove('enter'), 1100);
  }
}

// 대화를 바꾸면 그 대화의 기록을 처음부터 다시 받는다
function view(next) {
  closeFile();
  stick = true;
  touchedAt = 0;
  $('todown').hidden = true;
  sid = next;
  document.body.classList.toggle('nochat', !sid);
  remember('sid', sid);
  stream?.close();
  loading('history', sid && '대화를 불러오는 중…');
  if (PANE && !sid) { handle({ type: 'reset' }); renderTabs(); return; }
  stream = new EventSource('/events?sid=' + encodeURIComponent(sid));
  stream.onmessage = (m) => handle(JSON.parse(m.data));
  renderTabs();
}

let opening = '';
async function openSession(t) {
  if (t.sid === sid || opening) return renderTabs();
  opening = t.sid;
  $('status').textContent = '대화 불러오는 중…';
  loading('open', '대화를 불러오는 중…');
  try {
    const ok = await post('open', { sid: t.sid, cwd: t.cwd, title: t.title, updatedAt: t.updatedAt, workspace });
    if (ok) view(t.sid);
    else setState('대기 중');
  } finally {
    opening = '';
    loading('open');
  }
}

// 대화는 맨 아래를 보고 있을 때만 새 글을 따라 내려간다. 위로 올려 읽는 중이면 그대로 두고 버튼을 보여준다.
// '올려 읽는 중' 은 휠·드래그·키로 올렸거나, 글 길이는 그대로인데 위치만 위로 간 경우다 (화면이 늘고 줄어 생긴 차이는 세지 않는다)
let stick = true;
let touchedAt = 0, holding = false;
let seen = { top: 0, height: 0, view: 0 }; // 마지막으로 본 위치와 길이
const remind = (node) => { seen = { top: node.scrollTop, height: node.scrollHeight, view: node.clientHeight }; };
function scroll(node) {
  if (node.id === 'stage' && !stick) return;
  node.scrollTop = node.scrollHeight;
  if (node.id === 'stage') remind(node);
}
function followChat() {
  stick = true;
  $('todown').hidden = true;
  scroll($('stage'));
}
function watchScroll() {
  const stage = $('stage');
  if (!stage.clientHeight) return; // 숨겨진 동안의 값은 믿지 않는다
  if (stage.scrollHeight - stage.scrollTop - stage.clientHeight < 60) stick = true;
  else if (holding || Date.now() - touchedAt < 1000 || (stage.scrollTop < seen.top - 4 && stage.scrollHeight === seen.height && stage.clientHeight === seen.view)) stick = false;
  else if (stick) scroll(stage);
  remind(stage);
  $('todown').hidden = stick || !$('chat').childElementCount;
}
for (const type of ['wheel', 'touchmove', 'keydown']) $('stage').addEventListener(type, () => { touchedAt = Date.now(); }, { passive: true });
$('stage').addEventListener('pointerdown', () => { holding = true; });
window.addEventListener('pointerup', () => { if (holding) touchedAt = Date.now(); holding = false; });
$('stage').addEventListener('scroll', watchScroll);
// 불러오기가 끝나 화면에 나타날 때, 파일을 보다 돌아올 때, 높이가 바뀔 때, 나타나는 움직임이 끝날 때도 맨 아래를 유지한다
const follow = new ResizeObserver(() => { if (stick) scroll($('stage')); else watchScroll(); });
follow.observe($('stage'));
follow.observe($('chat'));
$('chat').addEventListener('animationend', () => scroll($('stage')));
$('todown').onclick = followChat;
