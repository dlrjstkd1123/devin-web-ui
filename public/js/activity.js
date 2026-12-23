// 이번 요청의 스킬·MCP, MCP 목록
let calls = new Map(); // 이번 요청의 MCP 호출: toolCallId -> { server, tool, status }

const openUses = new Set(); // 펼쳐 둔 카드는 다시 그려도 펼쳐 둔다
// 처음에는 제목만 보이고, 누르면 세부 내역이 펼쳐진다
function useCard(kind, title, state, label) {
  const card = el('details', 'use ' + state);
  const head = el('summary', 'uhead');
  const key = kind + ':' + title;
  card.open = openUses.has(key);
  card.ontoggle = () => (card.open ? openUses.add(key) : openUses.delete(key));
  const badge = el('span', 'tkind tk-' + kind);
  badge.append(icon(kind));
  head.append(badge, el('b', '', title), el('span', 'ustate', label));
  card.append(head);
  return card;
}

function renderLoaded() {
  renderNow();
  const box = $('loaded');
  box.replaceChildren();
  if (!loadedNow.size) return box.append('아직 없음');
  for (const [name, paths] of loadedNow) {
    const card = useCard('spark', skillName(name), busy ? 'active' : '', busy ? '● 활성' : '● 사용함');
    card.append(el('small', '', isTeam(name) ? '공통 스킬' : '개인 스킬'));
    for (const p of paths) card.append(el('small', '', `[${source(p)}] ${p}`));
    if (!paths.size) card.append(el('small', '', 'skill 도구로 로드 (Devin이 파일 경로는 알려주지 않음)'));
    box.append(card);
  }
}

function renderUse() {
  const box = $('mcpuse');
  box.replaceChildren();
  const servers = new Map();
  for (const call of calls.values()) servers.set(call.server, [...(servers.get(call.server) || []), call]);
  if (!servers.size) box.append('아직 없음');
  for (const [server, list] of servers) {
    const running = list.some((c) => c.status === 'running');
    const failed = !running && list.at(-1).status === 'failed';
    const card = useCard('plug', server, running ? 'active' : failed ? 'failed' : '', running ? '● 실행 중' : failed ? '✕ 실패' : '● 사용함');
    card.firstChild.lastChild.before(el('em', 'ucount', `${list.length}회`));
    for (const c of list) card.append(el('small', 'tool ' + c.status, c.tool));
    box.append(card);
  }
  renderMcp();
  renderNow();
}

// MCP 호출은 도구 이름이 mcp__서버__도구 형태, 도구 목록 조회는 server_name 을 가진다
function detectMcp(tool, update) {
  const meta = update._meta || {};
  const match = String(meta['cognition.ai/toolName'] || meta['cognition.ai/inferenceToolName'] || '').match(/^mcp__(.+?)__(.+)$/);
  let call = calls.get(tool.toolCallId);
  if (!call) {
    if (match) call = { server: match[1], tool: match[2] };
    else if (tool.rawInput?.server_name) call = { server: tool.rawInput.server_name, tool: tool.rawInput.tool_name || '도구 목록 조회' };
    else return;
    calls.set(tool.toolCallId, call);
  }
  call.status = tool.status === 'completed' || tool.status === 'failed' ? tool.status : 'running';
  renderUse();
}

let mcp = new Map(); // 이름 -> { status, message }

function renderMcp() {
  const box = $('mcp');
  box.replaceChildren();
  const labels = { configured: '○ 대기 (호출 시 연결)', connected: '● 연결됨', connecting: '… 연결 중', failed: '✖ 실패' };
  const connected = [...mcp.values()].filter((s) => s.status === 'connected').length;
  $('mcpcount').textContent = mcp.size ? `(${connected}/${mcp.size} 연결)` : '';
  if (!mcp.size) return box.append('새 대화를 시작하면 표시됩니다');
  for (const [name, info] of [...mcp].sort((a, b) => a[0].localeCompare(b[0]))) {
    const running = [...calls.values()].some((c) => c.server === name && c.status === 'running');
    const off = Boolean(info.disabled);
    const row = listRow('mcp ' + (off ? 'off' : info.status) + (running ? ' busy' : ''), name, off ? '꺼짐' : running ? '● 사용 중' : labels[info.status]);
    const toggle = el('button', 'switch' + (off ? '' : ' on'));
    toggle.type = 'button';
    toggle.title = off ? '켜기' : '끄기';
    toggle.onclick = () => post('mcpToggle', { cwd: workspace, name, disabled: !off });
    if (/^(mariadb|oracle|postgresql)-/.test(name)) {
      const pen = el('button', 'medit');
      pen.type = 'button';
      pen.title = '접속 정보 수정';
      pen.append(icon('edit'));
      pen.onclick = (e) => { e.stopPropagation(); openDbEdit(name); };
      row.append(pen);
    }
    row.append(toggle);
    row.title = [info.message, info.source].filter(Boolean).join('\n');
    box.append(row);
  }
}
