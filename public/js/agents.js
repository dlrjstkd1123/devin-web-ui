// 서브에이전트: 무엇이 돌고 있는지 다이어그램으로 보여준다
// Devin 이 보내는 것: 시작(이름·할 일·모델), 그 서브에이전트가 쓴 도구(parentAgentId), 완료(성공 여부·요약).
// 지난 대화를 다시 열면 '띄웠다' 는 호출만 남아 있어 이름과 할 일만 보여줄 수 있다.
let agents = new Map(); // agentId -> 서브에이전트
let launches = new Map(); // run_subagent 호출 id -> { title, task, ... }
let agentPick = ''; // 자세히 보는 것
let agentClock = null;
let agentTurn = 0; // 몇 번째 요청인지. 이전 요청에서 끝난 것은 접어 둔다
let agentShowOld = false;

const AGENT_STATE = { running: '실행 중', done: '완료', failed: '실패', stopped: '중지됨', past: '지난 기록' };

function resetAgents() {
  agents = new Map();
  launches = new Map();
  agentPick = '';
  agentTurn = 0;
  agentShowOld = false;
  renderAgents();
}

// 새 요청을 보내면 앞에서 끝난 것들은 접힌다
function nextAgentTurn() {
  agentTurn += 1;
  agentShowOld = false;
  renderAgents();
}

// 도구 이벤트를 살펴본다. 서브에이전트 자체의 시작·완료 알림이면 true (작업 기록 카드는 만들지 않는다)
function trackAgent(update) {
  const meta = update._meta || {};
  const started = meta['cognition.ai/subagent_started'];
  const completed = meta['cognition.ai/subagent_completed'];
  const owner = meta['cognition.ai/subagent_context']?.parentAgentId;
  const get = (id) => agents.get(id) || agents.set(id, { id, title: '서브에이전트', parent: 'root', status: 'running', turn: agentTurn, steps: new Map() }).get(id);
  if (started) {
    const a = get(started.agentId);
    Object.assign(a, { title: started.title, task: started.task, profile: started.profile, model: started.model, background: started.isBackground, parent: owner || 'root', from: ready ? Date.now() : 0 });
    const launch = [...launches.values()].find((l) => !l.claimed && l.title === a.title);
    if (launch) launch.claimed = true;
  }
  if (completed) {
    const a = get(completed.agentId);
    Object.assign(a, { status: completed.success ? 'done' : 'failed', summary: completed.summary, to: ready ? Date.now() : 0 });
  }
  if (!started && !completed) {
    if (owner && agents.has(owner)) {
      const steps = agents.get(owner).steps;
      const step = { ...steps.get(update.toolCallId) };
      if (update.title) step.title = update.title;
      if (update.status) step.status = update.status;
      steps.set(update.toolCallId, step);
    } else if (update.toolCallId.startsWith('run_subagent')) {
      const launch = launches.get(update.toolCallId) || { id: update.toolCallId, parent: 'root', status: 'past', turn: agentTurn, steps: new Map() };
      if (update.rawInput) Object.assign(launch, { title: update.rawInput.title, task: update.rawInput.task, profile: update.rawInput.profile });
      if (update.status === 'failed') launch.status = 'failed';
      launches.set(update.toolCallId, launch);
    } else return false;
  }
  renderAgents();
  return Boolean(started || completed);
}

function stopAgents() {
  for (const a of agents.values()) if (a.status === 'running') a.status = 'stopped';
  renderAgents();
}

// 시작 알림이 있는 것 + (지난 대화처럼) 호출 기록만 있는 것
const agentList = () => [...agents.values(), ...[...launches.values()].filter((l) => !l.claimed && l.title)];

function seconds(a) {
  if (!a.from) return '';
  const s = Math.round(((a.status === 'running' ? Date.now() : a.to || a.from) - a.from) / 1000);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
}

function agentNode(a) {
  const node = el('button', `anode ${a.status}${a.id === agentPick ? ' pick' : ''}`);
  node.type = 'button';
  const now = [...a.steps.values()].reverse().find((s) => s.status !== 'completed' && s.status !== 'failed');
  node.append(el('b', '', a.title || '서브에이전트'));
  node.append(el('span', 'state', [AGENT_STATE[a.status], seconds(a), a.steps.size ? `도구 ${a.steps.size}회` : ''].filter(Boolean).join(' · ')));
  node.append(el('small', '', a.status === 'running' ? now?.title || '생각하는 중…' : a.summary || a.task || ''));
  node.onclick = () => { agentPick = agentPick === a.id ? '' : a.id; renderAgents(); };
  return node;
}

function agentBranch(list, parent) {
  const children = list.filter((a) => a.parent === parent);
  if (!children.length) return null;
  const branch = el('ul');
  for (const a of children) {
    const item = el('li', a.status);
    item.append(agentNode(a));
    const next = agentBranch(list, a.id);
    if (next) item.append(next);
    branch.append(item);
  }
  return branch;
}

function renderAgents() {
  const list = agentList();
  const running = list.filter((a) => a.status === 'running').length;
  $('agentopen').textContent = running ? `● 서브에이전트 ${running}개 실행 중` : '서브에이전트';
  $('agentopen').classList.toggle('busy', running > 0);
  clearInterval(agentClock);
  if (!$('agentmodal').open) return;
  if (running) agentClock = setInterval(renderAgents, 1000); // 걸린 시간을 갱신한다

  const root = el('div', 'anode main' + (busy ? ' running' : ''));
  root.append(el('b', '', '메인 에이전트'), el('span', 'state', busy ? '작업 중' : '대기'), el('small', '', `서브에이전트 ${list.length}개`));
  const tree = el('div', 'atree');
  tree.append(root);
  // 실행 중이거나 이번 요청의 것만 펼친다. 아래에 딸린 것이 보이면 그 위도 보여준다
  const old = list.filter((a) => a.status !== 'running' && a.turn < agentTurn);
  const shown = new Set(list.filter((a) => agentShowOld || !old.includes(a)));
  for (const a of [...shown]) for (let up = agents.get(a.parent); up; up = agents.get(up.parent)) shown.add(up);
  const branch = agentBranch(list.filter((a) => shown.has(a)), 'root');
  if (branch) tree.append(branch);
  else if (!list.length) tree.append(el('p', '', '이 대화에서는 아직 서브에이전트를 띄우지 않았습니다. 예: "서브에이전트 2개로 A와 B를 동시에 조사해줘"'));
  $('agentmap').replaceChildren(tree);
  if (old.length) {
    const toggle = el('button', 'aold', `${agentShowOld ? '▾' : '▸'} 이전 완료 ${old.length}개`);
    toggle.type = 'button';
    toggle.onclick = () => { agentShowOld = !agentShowOld; renderAgents(); };
    $('agentmap').append(toggle);
  }

  const picked = [...shown].find((a) => a.id === agentPick);
  const detail = $('agentdetail');
  detail.hidden = !picked;
  if (!picked) return;
  detail.replaceChildren(el('h4', '', picked.title), el('p', 'meta', [picked.profile, picked.model, picked.background ? '백그라운드' : ''].filter(Boolean).join(' · ')));
  if (picked.task) detail.append(el('h5', '', '맡긴 일'), el('pre', '', picked.task));
  if (picked.steps.size) {
    const steps = el('ol');
    for (const step of picked.steps.values()) steps.append(el('li', step.status || '', step.title || '도구'));
    detail.append(el('h5', '', '사용한 도구'), steps);
  }
  if (picked.summary) detail.append(el('h5', '', '결과'), el('pre', '', picked.summary));
  if (picked.status === 'past') detail.append(el('p', 'meta', '지난 대화는 Devin 이 도구 사용 내역과 결과를 남기지 않아 맡긴 일만 볼 수 있습니다.'));
}

$('agentopen').onclick = () => { $('agentmodal').showModal(); renderAgents(); cascade(document.querySelectorAll('#agentmap .anode')); };
$('agentclose').onclick = () => $('agentmodal').close();
$('agentmodal').onclose = () => clearInterval(agentClock);
