// 스킬 목록과 로드 감지
// 접어 둔 목록은 브라우저에 기억해 둔다
const folded = new Set(JSON.parse(localStorage.getItem('folded') || '[]'));
function toggleFold(key) {
  folded.has(key) ? folded.delete(key) : folded.add(key);
  localStorage.setItem('folded', JSON.stringify([...folded]));
  applyFolds();
  const items = { mcp: '#dbadd, #mcpfile, #mcp > *', skills: '#filter, #list .group, #list .gbody:not(.closed) > *', 'use-skill': '#loaded > *', 'use-mcp': '#mcpuse > *', 'use-log': '#log > *' }[key];
  if (items) cascade(document.querySelectorAll(items), !folded.has(key));
}
function applyFolds() {
  for (const head of document.querySelectorAll('h2.fold')) {
    const closed = folded.has(head.dataset.fold);
    head.classList.toggle('folded', closed);
    head.setAttribute('aria-expanded', !closed);
    head.parentElement.classList.toggle('fold-' + head.dataset.fold, closed); // 왼쪽 목록과 오른쪽 기록이 함께 쓴다
  }
}

function renderSkills() {
  const word = $('filter').value.toLowerCase();
  const list = $('list');
  list.replaceChildren();
  $('count').textContent = skills.size ? `(${skills.size})` : '';
  const team = new Set([...skills.keys()].filter(isTeam).map(skillName));
  for (const [title, wanted] of [['공통 스킬', true], ['개인 스킬', false]]) {
    const group = [...skills]
      .filter(([key, info]) => isTeam(key) === wanted && (!word || (skillName(key) + info.description).toLowerCase().includes(word)))
      .sort((a, b) => skillName(a[0]).localeCompare(skillName(b[0])));
    if (!skills.size) break;
    const key = wanted ? 'team' : 'mine';
    const closed = folded.has(key) && !word; // 검색 중에는 접어 둔 묶음도 보여준다
    const head = el('h3', 'group fold' + (closed ? ' folded' : ''), `${title} ${group.length}`);
    head.tabIndex = 0;
    head.setAttribute('aria-expanded', !closed);
    const body = el('div', 'gbody' + (closed ? ' closed' : ''));
    head.onclick = () => {
      toggleFold(key);
      const now = folded.has(key) && !$('filter').value;
      head.classList.toggle('folded', now);
      head.setAttribute('aria-expanded', !now);
      body.classList.toggle('closed', now);
      cascade(body.children, !now);
    };
    head.onkeydown = (event) => { if (event.key === 'Enter') head.onclick(); };
    list.append(head, body);
    if (!group.length) body.append(el('small', 'none', word ? '검색 결과 없음' : '없음'));
    for (const [key, info] of group) {
      const sub = [used.has(key) ? '● 로드됨' : '스킬', !wanted && team.has(key) ? '공통에도 있음' : ''].filter(Boolean).join(' · ');
      const row = listRow('skill' + (used.has(key) ? ' used' : ''), skillName(key), sub);
      row.title = info.description + '\n\n클릭하면 입력창에 /명령을 넣습니다.';
      row.onclick = () => pickSkill(commandOf(key));
      body.append(row);
    }
  }
  renderHome();
}

function markLoaded(name, path) {
  if (!loadedNow.has(name)) {
    loadedNow.set(name, new Set());
    addNote('ok', `${isTeam(name) ? '공통' : '개인'} 스킬 로드`, [[skillName(name)]]);
    bubble = null;
  }
  if (path) loadedNow.get(name).add(path);
  used.add(name);
  renderLoaded();
  renderSkills();
}

// 로드 신호는 두 가지: skill 도구 호출(경로 없음), 또는 SKILL.md 파일 읽기(경로 있음)
function detectSkill(tool) {
  if (tool.rawInput?.skill && tool.status === 'completed') markLoaded(skillKey(String(tool.rawInput.skill)));
  const paths = [...(tool.locations || []).map((l) => l.path), tool.rawInput?.file_path].filter(Boolean);
  for (const p of paths) {
    const match = p.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i);
    // 팀 플러그인의 파일은 …/plugins/cache/account-upload_<팀이름>-<번호>/… 에 내려온다
    const plugin = p.match(/[\\/]plugins[\\/]cache[\\/]account-upload_([a-z0-9]+(?:-[a-z]+)*)-[0-9a-f]+[\\/]/i);
    if (match) markLoaded(plugin ? `${plugin[1]}:${match[1]}` : match[1], p);
  }
}

// 팀 플러그인(공통 스킬)을 지금 받아 온다. 안 되면 이유(로그인·계정·git)를 알림으로 알려 준다
$('getteam').onclick = async () => {
  const button = $('getteam');
  button.disabled = true;
  button.textContent = '받아오는 중…';
  const result = await post('pluginsUpdate', {}).catch(() => null);
  button.disabled = false;
  button.textContent = '공통 스킬 받아오기';
  if (!result) return;
  const kind = result.diagnosis?.kind;
  $('devinlogin').hidden = kind !== 'login'; // 로그인이 필요할 때만 로그인 버튼을 보여 준다
  const installed = result.plugins ? '\n\n이 PC 에 설치된 플러그인:\n' + result.plugins : '';
  if (kind && kind !== 'ok') return toast(result.diagnosis.message + installed, 'error');
  toast(result.ok ? '플러그인을 업데이트했습니다. 새 대화를 열면 최신 공통 스킬이 나옵니다.' + installed : '플러그인 업데이트에 실패했습니다.\n' + (result.text || '이유를 알 수 없습니다.') + installed, result.ok ? 'success' : 'error');
};
$('devinlogin').onclick = async () => {
  const result = await post('devinLogin', {}).catch(() => null);
  if (result?.started) toast('브라우저가 열립니다. 팀 계정으로 로그인한 뒤, 이 화면에서 "공통 스킬 받아오기"를 다시 눌러 주세요.', 'success');
};
