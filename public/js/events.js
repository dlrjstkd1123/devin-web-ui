// 서버에서 오는 이벤트 처리
// 작업 기록 한 줄: 종류 아이콘, 한 일, 대상 경로, 상태
const TOOL_KINDS = { read: ['file', '읽기'], edit: ['edit', '수정'], delete: ['edit', '삭제'], move: ['edit', '이동'], execute: ['terminal', '실행'], search: ['search', '검색'], fetch: ['browser', '가져오기'] };
const shortPaths = (text) => text.replace(/(?<![\w.-])(?:[A-Za-z]:|~)?[\\/][^\s"'`|;]*[\\/][^\s"'`|;]+/g, (path) => path.split(/[\\/]/).filter(Boolean).slice(-2).join('/'));
function toolRow(id, d) {
  const title = shortPaths(String(d.title || d.kind || '도구').replace(/`/g, ''));
  const [name, label] = id.startsWith('run_subagent') || /subagent/i.test(title) ? ['agent', '에이전트'] : /skill/i.test(title) ? ['spark', '스킬'] : TOOL_KINDS[d.kind] || ['plug', '도구'];
  const target = String(d.locations?.[0]?.path || d.rawInput?.command || '');
  const short = shortPaths(target);
  const row = el('summary');
  row.title = `${d.title || ''}\n${target}`.trim();
  const badge = el('span', 'tkind tk-' + name);
  badge.append(icon(name));
  const text = el('span', 'ttext');
  text.append(el('b', '', title));
  const sub = short && !title.includes(short.split('/').at(-1)) ? `${label} · ${short}` : label;
  text.append(el('small', '', sub));
  row.append(badge, text, el('span', 'tstate'));
  return row;
}
// 작업 기록은 요청별로 묶는다. 새 요청이 오면 지난 묶음은 접는다 (직접 펼치거나 접은 것은 그대로 둔다)
let logGroup = null;
function startLogGroup(text) {
  for (const old of $('log').querySelectorAll('.lturn')) if (!old.dataset.kept) old.open = false;
  const group = el('details', 'lturn');
  group.open = true;
  const head = el('summary', 'logturn');
  // 수정 요청은 안내문이 모두 같으므로 사용자가 적은 내용을 제목으로 쓴다
  head.append(el('span', '', /^요청: (.+)$/m.exec(text)?.[1] || text), el('em', 'lcount'));
  head.title = text.slice(0, 600);
  head.onclick = () => { group.dataset.kept = '1'; };
  group.append(head);
  $('log').append(group);
  logGroup = group;
}
function renderTool(update) {
  if (trackAgent(update)) return;
  let t = tools.get(update.toolCallId);
  if (!t) {
    t = { data: {}, node: el('details', 'card') };
    tools.set(update.toolCallId, t);
    if (ready) t.node.classList.add('fresh');
    const group = logGroup?.isConnected ? logGroup : null;
    (group || $('log')).append(t.node);
    if (group) group.querySelector('.lcount').textContent = `${group.querySelectorAll(':scope > .card').length}개`;
  }
  for (const [key, value] of Object.entries(update)) if (value != null) t.data[key] = value;
  const d = t.data;
  const open = t.node.open;
  t.node.replaceChildren(toolRow(update.toolCallId, d));
  t.node.open = open;
  t.node.dataset.status = d.status === 'completed' || d.status === 'failed' ? d.status : 'running';
  if (d.rawInput) t.node.append(el('pre', '', JSON.stringify(d.rawInput, null, 2)));
  for (const c of d.content || []) {
    if (c.type === 'diff') t.node.append(el('pre', '', `${c.path} 변경 (채팅 화면에 표시)`));
    else if (c.content?.text) t.node.append(el('pre', '', c.content.text));
  }
  detectSkill(d);
  detectMcp(d, update);
  if (d.status === 'completed') for (const c of d.content || []) if (c.type === 'diff') showDiff(update.toolCallId, c);
  scroll($('activity'));
}

// used/size 는 대화 컨텍스트 크기, 나머지는 마지막 모델 호출의 입력/출력/캐시 토큰
function renderUsage(u) {
  const meta = u?._meta || {};
  const agentId = meta["cognition.ai/subagent_context"]?.parentAgentId;
  if (agentId && agentId !== "root") return;
  const n = (v) => Number(v || 0).toLocaleString();
  const percent = u ? (u.used / u.size) * 100 : 0;
  $("usagetext").textContent = u ? `대화 길이 ${Math.round(percent)}%` : "대화 길이 0%";
  $("usagebar").value = percent / 100;
  $("usage").title = $("usagesub").textContent = u ? `요금 사용량이 아니라, 지금 대화가 모델의 기억 공간을 채운 비율입니다.\n${n(u.used)} / ${n(u.size)} 토큰\n최근 호출 · 입력 ${n(meta["cognition.ai/inputTokens"])} · 출력 ${n(meta["cognition.ai/outputTokens"])} · 캐시 ${n(meta["cognition.ai/cachedReadTokens"])}` : "";
}

let skillsFromChat = false; // 열린 대화가 알려 준 목록이 있으면 그것을 쓴다
function setSkills(commands) {
  skills = new Map();
  for (const c of commands) {
    const name = skillKey(c.name);
    const info = skills.get(name) || { description: c.description || '', commands: [] };
    info.commands.push(c.name);
    skills.set(name, info);
  }
  renderSkills();
}

function onUpdate(u) {
  if (u.sessionUpdate === 'usage_update') {
    renderUsage(u);
  } else if (u.sessionUpdate === 'agent_message_chunk') {
    bubble ||= addMessage('agent', '');
    bubble.raw = (bubble.raw || '') + (u.content.text || '');
    renderText(bubble, bubble.raw);
    scroll($('stage'));
  } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
    bubble = null;
    trackReview(u);
    renderTool(u);
  } else if (u.sessionUpdate === 'available_commands_update') {
    skillsFromChat = true;
    setSkills(u.availableCommands.filter((c) => c._meta?.['cognition.ai/category'] === 'Skills'));
  } else if (u.sessionUpdate === 'config_option_update') {
    config = u.configOptions;
    renderChips();
    if (!$('picker').hidden) renderModels();
  } else if (u.sessionUpdate === 'current_mode_update') {
    $('mode').value = u.currentModeId;
    renderChips();
  }
}

function showPermission(e) {
  const box = el('div', 'permission');
  box.id = 'perm-' + e.requestId;
  const head = el('div', 'phead');
  const mark = el('span', 'pmark');
  mark.append(icon('lock'));
  const words = el('div');
  words.append(el('strong', '', '승인이 필요합니다'));
  if (e.toolCall?.title) words.append(el('small', '', e.toolCall.title));
  head.append(mark, words);
  box.append(head);
  if (e.toolCall?.rawInput) box.append(el('pre', '', JSON.stringify(e.toolCall.rawInput, null, 2)));
  const actions = el('div', 'pactions');
  let primary = false;
  for (const option of e.options) {
    const button = el('button', '', option.name);
    button.type = 'button';
    // 색으로 구분: 첫 허용은 강조, 권한 건너뛰기는 주의, 거절은 조용하게
    if (/bypass/i.test(`${option.name} ${option.optionId}`)) button.className = 'risky';
    else if (/^reject/.test(option.kind || '') || /^no\b|reject|deny/i.test(option.name)) button.className = 'no';
    else if (!primary) { button.className = 'yes'; primary = true; }
    button.onclick = () => post('permission', { requestId: e.requestId, optionId: option.optionId });
    actions.append(button);
  }
  box.append(actions);
  $('chat').append(box);
  followChat(); // 승인 요청은 놓치지 않게
}

let lastSignal = Date.now();

function handle(e) {
  lastSignal = Date.now();
  if (e.type === 'loaded') { loading('history'); if (!busy) addAnswerTools(); scroll($('stage')); }
  else if (e.type === 'reset') {
    pending.clear();
    skillsFromChat = false; skills = new Map(); loadedNow = new Map(); used = new Set(); tools = new Map();
    bubble = null; ready = false; busy = false; resetReview();
    $('chat').replaceChildren(); $('log').replaceChildren();
    resetAgents();
    mcp = new Map(); calls = new Map(); config = []; diffs = new Map(); changes = []; renderReview(); $('mcpnote').hidden = true; $('picker').hidden = true; renderUsage();
    renderMcp(); renderLoaded(); renderUse(); renderSkills(); setState('대화를 시작하세요');
  } else if (e.type === 'view') {
    if (!inWorkspace(e.cwd)) loadOverview(e.cwd);
  } else if (e.type === 'sessions') {
    const mine = e.list.filter((t) => inWorkspace(t.cwd));
    for (const t of mine) {
      const old = listed.find((x) => x.sid === t.sid);
      if (old) Object.assign(old, t);
      else listed.unshift(t);
    }
    renderTabs();
  } else if (e.type === 'switch') {
    listed = listed.filter((t) => t.sid !== sid);
    if (PANE && owner.delete('talk:' + sid)) owner.set('talk:' + e.sid, SLOT);
    view(e.sid);
  } else if (e.type === 'state') {
    ready = e.ready;
    busy = e.busy;
    config = e.configOptions || config;
    for (const c of config) if (pending.has(c.id)) c.currentValue = pending.get(c.id);
    if (e.modes) $('mode').replaceChildren(...e.modes.availableModes.map((m) => new Option(m.name, m.id)));
    if (e.modeId) $('mode').value = pending.get('mode') || e.modeId;
    if (!busy) for (const c of calls.values()) if (c.status === 'running') c.status = 'stopped';
    renderLoaded(); renderUse();
    setState(busy ? '작업 중…' : '대기 중');
  } else if (e.type === 'user') {
    nextAgentTurn();
    followChat(); // 내가 보낸 글은 바로 보이게
    busy = true; bubble = null; loadedNow = new Map(); calls = new Map(); renderLoaded(); renderUse();
    addAnswerTools();
    resetReview();
    linkAttached(addMessage('user', e.text));
    startLogGroup(e.text); // 어느 요청에서 한 일인지 나눠 보여준다
    setState('작업 중…');
  } else if (e.type === 'turn_end') {
    busy = false; bubble = null;
    addAnswerTools();
    for (const c of calls.values()) if (c.status === 'running') c.status = 'stopped';
    renderLoaded(); renderUse(); loadPlan(); refreshFiles();
    if (e.stopReason === 'cancelled') stopAgents(); else renderAgents();
    setState(e.stopReason === 'cancelled' ? '중지됨' : '대기 중');
  } else if (e.type === 'mcp') { mcp.set(e.name, { ...mcp.get(e.name), ...e }); renderMcp(); }
  else if (e.type === 'skills') { if (!skillsFromChat) setSkills(e.list); }
  else if (e.type === 'mcp_list') {
    for (const name of [...mcp.keys()]) if (!e.names.includes(name)) mcp.delete(name);
    renderMcp();
  }
  else if (e.type === 'mcp_config') {
    const { type, ...server } = e;
    if (busy && mcp.has(e.name) && e.disabled !== undefined && Boolean(mcp.get(e.name).disabled) !== e.disabled) $('mcpnote').hidden = false;
    mcp.set(e.name, { status: 'configured', ...mcp.get(e.name), ...server });
    renderMcp();
  } else if (e.type === 'reloading') {
    ready = false;
    $('mcpnote').hidden = true;
    for (const info of mcp.values()) info.status = 'configured';
    renderMcp();
    setState('설정 적용 중…');
  }
  else if (e.type === 'changes') { changes = e.list; renderReview(); refreshFiles(); }
  else if (e.type === 'reviewed') {
    for (const card of diffs.values()) if (!e.accept && e.files.includes(card.dataset.path)) { card.classList.add('rejected'); card.open = false; }
    addNote(e.accept ? 'ok' : 'undo', e.accept ? '승인' : '거부하고 되돌림', e.files.map((f) => [f.split(/[\\/]/).at(-1), f]));
    bubble = null;
  }
  else if (e.type === 'update') onUpdate(e.update);
  else if (e.type === 'permission') showPermission(e);
  else if (e.type === 'permission_done') $('perm-' + e.requestId)?.remove();
  else if (e.type === 'error') addMessage('error', e.text);
  else if (e.type === 'rewrite_chunk') rewriting.get(e.rid)?.(e.text);
}
