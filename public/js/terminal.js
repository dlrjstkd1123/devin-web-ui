// CLI 터미널: Devin CLI 를 화면 안에서 쓴다 (xterm.js 는 Devin IDE 에 들어 있는 것)
let term = null, termId = '', termStream = null, termReplaying = false;
let termQueue = '', termSending = false;
let termFrom = {}, termClosing = null, termOpts = {}, termCur = null; // termCur: 지금 보이는 터미널 { key, agent } // termOpts: { agent, resume } (Claude · Codex) // 터미널을 열 때의 대화와 워크스페이스

async function termCall(action, body) {
  const res = await fetch('/api/' + action, { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: JSON.stringify(body) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (res?.ok) return data;
  toast(data.error || 'UI 서버에 연결할 수 없습니다.', 'error');
  return null;
}

// 입력은 친 순서대로 하나씩 보낸다
async function termType(data) {
  termQueue += data;
  if (termSending) return;
  termSending = true;
  while (termQueue) {
    const next = termQueue;
    termQueue = '';
    await termCall('termInput', { id: termId, data: next });
  }
  termSending = false;
}

// 터미널은 탭 줄 아래, 이 칸의 나머지를 덮는다
function termPlace() {
  const box = $('chatwrap').getBoundingClientRect(), top = $('tabs').getBoundingClientRect().bottom;
  Object.assign($('terminal').style, { left: box.left + 'px', top: top + 'px', width: box.width + 'px', height: Math.max(0, box.bottom - top) + 'px' });
}
new ResizeObserver(() => { if (!$('terminal').hidden) { termPlace(); termFit(); } }).observe($('chatwrap'));
addEventListener('resize', () => { if (!$('terminal').hidden) termPlace(); });

// 터미널을 끄지 않고 화면만 거둔다 (Claude · Codex)
function termDetach() {
  if ($('terminal').hidden || !termCur) return;
  $('terminal').hidden = true;
  termStream?.close();
  termStream = null;
  termId = '';
  termCur = null;
  termLabel();
  renderTabs?.();
}

function termFit() {
  if (!term || $('terminal').hidden) return;
  const cell = term._core._renderService.dimensions.css.cell;
  if (!cell.width) return;
  const cols = Math.max(20, Math.floor(($('termhost').clientWidth - 30) / cell.width));
  const rows = Math.max(5, Math.floor(($('termhost').clientHeight - 16) / cell.height));
  if (cols === term.cols && rows === term.rows) return;
  term.resize(cols, rows);
  if (termId) termCall('termResize', { id: termId, cols, rows });
}

function termCreate() {
  term = new Terminal({ fontFamily: 'Consolas, "Cascadia Mono", "Malgun Gothic", monospace', fontSize: 14, cursorBlink: true, scrollback: 5000, theme: { background: '#0b0c0f' } });
  term.open($('termhost'));
  // 다시 붙을 때 지난 출력을 되풀이하면서 생기는 자동 응답은 보내지 않는다
  term.onData((data) => { if (!(termReplaying && data.startsWith('\x1b'))) termType(data); });
  // 화면 색을 묻는 신호에는 답하지 않는다. 답이 늦게 가면 프롬프트에 "10;rgb:…" 같은 글자로 입력된다
  for (const code of [4, 10, 11, 12]) term.parser.registerOscHandler(code, (data) => data.includes('?'));
  // 선택한 글이 있으면 Ctrl+C 는 복사, Ctrl+V 는 붙여넣기
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown' || !e.ctrlKey) return true;
    if (e.code === 'KeyC' && term.hasSelection()) { navigator.clipboard.writeText(term.getSelection()); term.clearSelection(); return false; }
    return e.code !== 'KeyV';
  });
  new ResizeObserver(termFit).observe($('termhost'));
}

// 버튼은 지금 화면의 반대쪽으로 가는 이름을 보여준다
function termLabel() {
  const open = !$('terminal').hidden;
  $('termbtn').replaceChildren(icon(open ? 'chat' : 'terminal'), open ? '채팅' : 'CLI 터미널');
  $('termbtn').title = open ? '터미널을 끄고, 여기서 나눈 대화를 채팅에서 이어갑니다' : '지금 대화를 Devin CLI 터미널에서 이어갑니다';
}

async function termStart(restart, opts = {}) {
  // Devin CLI 도 터미널 탭으로 다룬다 (서버에는 도구 이름을 보내지 않는다)
  if (!opts.agent) opts = { ...opts, agent: 'devin', resume: opts.fresh ? undefined : sid || undefined };
  const serverAgent = opts.agent === 'devin' ? undefined : opts.agent;
  if (!window.Terminal) return toast('터미널 화면 부품이 없습니다. Devin IDE 가 설치돼 있는지 확인해 주세요.', 'error');
  // 다른 터미널이 열려 있으면 먼저 거둔다
  const key = 'term:' + opts.agent + ':' + (opts.resume || 'new');
  if (!$('terminal').hidden && termCur?.key !== key) termHide();
  await termClosing;
  termOpts = opts;
  termCur = { key, agent: opts.agent };
  addTermTab(opts);
  if (opts.resume && serverAgent) unhideTalkId?.(opts.resume); // 지웠던 대화를 이어서 열면 목록에 다시 나온다
  $('terminal').hidden = false;
  termPlace();
  renderTabs?.();
  termLabel();
  $('termpath').textContent = { devin: 'Devin CLI', claude: 'Claude Code', codex: 'Codex' }[opts.agent] + ' · ' + (folders[0] || '');
  if (!term) termCreate();
  termFit();
  if (!termId) { term.reset(); term.write({ devin: 'Devin CLI', claude: 'Claude Code', codex: 'Codex' }[opts.agent] + ' 를 여는 중…\r\n'); termFrom = { sid, workspace }; }
  const opened = await termCall('termOpen', { sid: opts.fresh ? '' : sid, cwd: workspace, cols: term.cols, rows: term.rows, restart, agent: serverAgent, resume: serverAgent ? opts.resume : undefined });
  if (!opened) return termId ? null : termHide();
  if (opened.id !== termId || !termStream || termStream.readyState === EventSource.CLOSED) {
    termStream?.close();
    termId = opened.id;
    const stream = (termStream = new EventSource('/term?id=' + encodeURIComponent(termId)));
    stream.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.reset) { term.reset(); termReplaying = e.replay; term.write(e.data, () => { termReplaying = false; }); }
      else if (e.exit) { stream.close(); term.write('\r\n\x1b[33m[종료됐습니다. "채팅" 으로 돌아가거나 "다시 시작" 을 누르세요]\x1b[0m\r\n'); }
      else term.write(e.data);
    };
    stream.onerror = () => { if (stream.readyState === EventSource.CLOSED) term.write('\r\n\x1b[33m[연결이 끊겼습니다. "다시 시작" 을 누르세요]\x1b[0m\r\n'); };
  }
  termCall('termResize', { id: termId, cols: term.cols, rows: term.rows });
  term.focus();
}

// 채팅으로 돌아간다: 터미널을 끄고 대화를 넘겨받는다
function termHide() {
  if ($('terminal').hidden) return;
  if (termCur?.agent && termCur.agent !== 'devin') return termDetach();
  $('terminal').hidden = true;
  termCur = null;
  dropDevinTab?.(); // Devin CLI 터미널은 끄면 탭도 함께 사라진다 (대화는 채팅으로 돌아간다)
  termLabel();
  renderTabs?.();
  const id = termId, from = termFrom;
  if (!id) return;
  termStream?.close();
  termId = '';
  loading('term', '터미널의 대화를 이어받는 중…');
  termClosing = termCall('termClose', { id, sid: from.sid }).then((result) => {
    loading('term');
    // 그 사이 다른 대화나 워크스페이스로 옮기지 않았을 때만 새 대화를 연다
    if (result?.next && sid === from.sid && workspace === from.workspace) openSession(result.next);
  });
}
termLabel();
$('termbtn').onclick = () => ($('terminal').hidden ? termStart(false) : termHide());
$('termclose').onclick = termHide;
$('termrestart').onclick = () => termStart(true, termOpts);
$('workspace').addEventListener('change', termHide);
// 터미널 뒤에 가려지지 않게, 새 대화나 파일을 누르면 채팅 화면으로 돌아온다
$('gitpanel').addEventListener('click', (e) => { if (e.target.closest('.gitrow')) termHide(); });
$('tree').addEventListener('click', (e) => {
  const node = e.target.closest('.node');
  if (node && !node.querySelector('i:not(.li)').textContent) termHide(); // 폴더는 펼침 표시가 있다
});
