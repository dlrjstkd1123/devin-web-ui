// 대화 목록: 이 워크스페이스의 Devin · Claude · Codex 대화를 한곳에 모은다
let talkList = [], talkFor = '';
const AGENT_NAME = { devin: 'Devin', claude: 'Claude', codex: 'Codex' };

function ago(iso) {
  const min = Math.max(0, (Date.now() - new Date(iso)) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return Math.floor(min) + '분 전';
  if (min < 1440) return Math.floor(min / 60) + '시간 전';
  return Math.floor(min / 1440) + '일 전';
}

async function loadTalks() {
  if (!workspace) return;
  const res = await fetch('/transcripts?ws=' + encodeURIComponent(workspace), { headers: { 'x-devin-ui': '1' } }).catch(() => null);
  talkList = res?.ok ? await res.json() : [];
  talkFor = workspace;
  // 터미널 안에서 /resume 으로 대화를 바꿨다면 말을 하기 전에도 어떤 대화인지 알 수 있다
  const live = await fetch('/termsessions', { headers: { 'x-devin-ui': '1' } }).then((r) => r.json()).catch(() => []);
  for (const tab of termsOf()) {
    const mine = live.find((x) => x.key === termKey(tab) || (tab.agent === 'devin' && x.agent === 'devin')); // Devin 터미널은 하나뿐이다
    tab.live = mine?.sessionId;
    tab.liveTitle = mine?.title;
  }
}

// 지운 대화는 목록과 탭에서 감춘다. Claude · Codex 의 대화 파일은 그대로 두고 이 화면에서만 뺀다
// 감춘 대화: 번호 -> 감춘 시각. 그 뒤에 다시 이어서 말을 하면(파일이 새로 바뀌면) 다시 목록에 나온다
function hiddenTalks() {
  const raw = JSON.parse(localStorage.getItem('hiddenTalks') || '{}');
  return Array.isArray(raw) ? Object.fromEntries(raw.map((id) => [id, Date.now()])) : raw; // 예전 형식
}
function hideTalkId(id) {
  const map = hiddenTalks();
  map[id] = Date.now() + 5000; // 터미널을 끄면서 파일이 마지막으로 쓰이는 것은 다시 살린 것으로 보지 않는다
  localStorage.setItem('hiddenTalks', JSON.stringify(map));
}
function unhideTalkId(id) {
  const map = hiddenTalks();
  if (!(id in map)) return;
  delete map[id];
  localStorage.setItem('hiddenTalks', JSON.stringify(map));
}
const talkHidden = (t) => {
  const at = hiddenTalks()[t.id];
  if (!at) return false;
  if (new Date(t.updatedAt) > at) return false; // 감춘 뒤에 다시 이어 갔다
  return !termsOf().some((x) => x.agent === t.agent && (x.resume === t.id || x.live === t.id)); // 지금 터미널로 열려 있으면 보인다
};
// 탭의 ✕ 로 끈 터미널의 대화도 목록에서 뺀다. 새로 시작한 터미널은 그 뒤에 생긴 대화 파일을 찾아 뺀다
async function forgetTerm(t) {
  if (t.resume) return hideTalkId(t.resume);
  await new Promise((r) => setTimeout(r, 400));
  await loadTalks();
  const open = new Set(termsOf().map((x) => x.resume).filter(Boolean));
  for (const x of talkList) if (x.agent === t.agent && !open.has(x.id) && new Date(x.createdAt) >= t.startedAt - 2000) hideTalkId(x.id);
}

// 이 터미널이 이어 가는 대화 파일. 이어서 연 것은 번호로, 새로 시작한 것은 켠 뒤에 생기거나 바뀐 대화로 찾는다
function transcriptOf(tab) {
  if (tab.agent === 'devin') {
    if (!tab.live) return undefined;
    const saved = listed.find((t) => t.sid === tab.live);
    return { agent: 'devin', id: tab.live, title: saved?.title || tab.liveTitle || '', updatedAt: saved?.updatedAt || new Date().toISOString() };
  }
  const mine = talkList.filter((x) => x.agent === tab.agent);
  if (tab.live) return mine.find((x) => x.id === tab.live); // 지금 터미널이 열어 둔 대화
  if (tab.resume) return mine.find((x) => x.id === tab.resume);
  const since = tab.startedAt - 2000;
  const byNew = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
  return mine.filter((x) => new Date(x.createdAt) >= since).sort(byNew)[0] || mine.filter((x) => new Date(x.updatedAt) >= since).sort(byNew)[0];
}
// 위쪽 터미널 탭 이름을 그 대화의 제목으로 맞춘다
function syncTermTitles() {
  let changed = false;
  for (const tab of termsOf()) {
    const found = transcriptOf(tab);
    if (found && found.title && tab.title !== found.title) { tab.title = found.title; changed = true; }
  }
  if (changed) renderAll();
}

let talkSig = '';
async function renderTalks(quiet) {
  const panel = $('talkpanel');
  const head = el('h2', '', '대화');
  if (!workspace) return panel.replaceChildren(head, el('p', 'talkempty', '워크스페이스를 먼저 고르세요'));
  if (!quiet) panel.replaceChildren(head, el('p', 'talkempty', '불러오는 중…'));
  await loadTalks();
  syncTermTitles();
  const rows = [
    // 열어 두었지만 아직 말을 하지 않아 대화 파일이 없는 터미널
    ...termsOf().filter((tab) => !transcriptOf(tab)).map((tab) => ({
      agent: tab.agent, id: 'term-' + termKey(tab), title: '새 대화 · 아직 메시지 없음', updatedAt: new Date(tab.startedAt).toISOString(),
      open: () => termStart(false, tab), remove: () => closeTermTab(tab).then(() => renderTalks(true)),
    })),
    // 터미널에서 이어 가는 Devin 대화는 터미널 줄로 보인다
    ...termsOf().filter((tab) => tab.agent === 'devin' && transcriptOf(tab)).map((tab) => { const x = transcriptOf(tab); return { agent: 'devin', id: x.id, title: x.title || '터미널 대화', updatedAt: x.updatedAt, open: () => termStart(false, tab), remove: () => closeTermTab(tab).then(() => renderTalks(true)) }; }),
    ...listed.filter((t) => (!closedTalks().has(t.sid) || t.busy || t.waiting) && !termsOf().some((tab) => tab.agent === 'devin' && tab.live === t.sid)).map((t) => ({ agent: 'devin', id: t.sid, title: t.title, updatedAt: t.updatedAt || '', open: () => { closeFile(); termHide(); openSession(t); }, remove: () => { closeTalk(t); } })),
    ...talkList.filter((t) => !talkHidden(t)).map((t) => ({
      ...t,
      open: () => termStart(false, { agent: t.agent, resume: t.id, title: t.title }),
      remove: async () => {
        // 이 대화를 이어 가는 터미널(이어서 연 것, 또는 새로 시작해 이 대화를 만든 것)을 함께 끈다. 안 그러면 새로 열 때 이 대화로 다시 붙는다
        const open = termsOf().find((x) => x.agent === t.agent && (x.live === t.id || x.resume === t.id || (!x.resume && !x.live && new Date(t.createdAt) >= x.startedAt - 2000)));
        if (open) await closeTermTab(open);
        else await termCall('termKill', { cwd: workspace, agent: t.agent, resume: t.id, createdAt: t.createdAt });
        hideTalkId(t.id);
        renderTalks(true);
      },
    })),
  ].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const sig = JSON.stringify(rows.map((r) => [r.agent, r.id, r.title, r.updatedAt && ago(r.updatedAt)]));
  if (quiet && sig === talkSig) return; // 바뀐 것이 없으면 다시 그리지 않는다
  talkSig = sig;
  panel.replaceChildren(head, ...(rows.length ? rows.map((r) => {
    const row = el('button', 'talkrow');
    row.type = 'button';
    row.title = r.title;
    const del = el('span', 'del', '✕');
    del.title = '목록에서 지우기 (대화 파일은 지워지지 않습니다)';
    del.onclick = (e) => { e.stopPropagation(); r.remove(); };
    row.append(el('span', 'badge ' + r.agent, AGENT_NAME[r.agent]), el('span', 'ttl', r.title), el('small', '', r.updatedAt ? ago(r.updatedAt) : ''), del);
    row.onclick = r.open;
    return row;
  }) : [el('p', 'talkempty', '이 워크스페이스에는 아직 대화가 없습니다')]));
}

$('workspace').addEventListener('change', () => renderTalks());

// 새로 생긴 대화가 보이도록 2초마다 다시 읽는다
setInterval(async () => {
  if (PANE || document.hidden) return;
  renderTalks(true);
}, 2000);

if (!PANE) setTimeout(() => renderTalks(), 1500);

// ＋ 새 대화: 무엇으로 시작할지 고른다. Claude · Codex 는 항상 터미널
const startChoices = [
  ['chat', 'Devin · 대화', '채팅 화면에서 시작합니다', () => { termHide(); startChat(); }],
  ['terminal', 'Devin · 터미널', 'Devin CLI 를 터미널로 새로 시작합니다', () => termStart(false, { fresh: true })],
  ['terminal', 'Claude · 터미널', '이 워크스페이스 폴더에서 Claude Code 를 시작합니다', () => termStart(false, { agent: 'claude' })],
  ['terminal', 'Codex · 터미널', '이 워크스페이스 폴더에서 Codex 를 시작합니다', () => termStart(false, { agent: 'codex' })],
];
function startMenu() {
  $('startmenu')?.remove();
  const menu = el('div', 'fmenu');
  menu.id = 'startmenu';
  menu.popover = 'auto';
  menu.append(el('small', '', '새 대화'));
  for (const [kind, label, tip, run] of startChoices) {
    const item = el('button', 'startitem');
    item.type = 'button';
    item.title = tip;
    item.append(icon(kind), el('span', '', label));
    item.onclick = () => { menu.hidePopover(); run(); };
    menu.append(item);
  }
  document.body.append(menu);
  menu.showPopover();
  const box = $('start').getBoundingClientRect();
  Object.assign(menu.style, { top: box.bottom + 6 + 'px', left: box.left + 'px', minWidth: box.width + 'px' });
}
$('start').onclick = () => { if (!workspace) return toast('먼저 워크스페이스를 여세요', 'warning'); startMenu(); };
