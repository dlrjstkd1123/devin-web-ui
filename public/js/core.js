// 공통: 화면 상태, 서버 요청
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const PANE = params.has('pane'); // 나눠 띄운 화면인지
const SLOT = Number(params.get('pane')) || 0; // 0 왼쪽 위(본 화면), 1 오른쪽 위, 2 왼쪽 아래, 3 오른쪽 아래
if (PANE) document.body.classList.add('inpane');
const remember = (key, value) => { if (!PANE) localStorage.setItem(key, value); };
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

let skills = new Map(); // 키 -> { description, commands[] }. 팀 공통은 '팀이름:스킬', 개인은 '스킬'

// team.json 의 prefix 로 시작하는 플러그인의 스킬은 '공통', 그 밖은 모두 '개인'
const teamPattern = window.TEAM?.prefix && new RegExp(`^${window.TEAM.prefix.replace(/[^\w-]/g, '')}(-[\\w-]+)?:`);
const isTeam = (key) => Boolean(teamPattern) && teamPattern.test(key);
const skillName = (key) => key.split(':').pop();
const skillKey = (command) => (isTeam(command) ? command : skillName(command));
let loadedNow = new Map(); // 이번 요청: 이름 -> 경로 Set
let used = new Set(); // 이번 대화에서 한 번이라도 로드됨
let tools = new Map();
let bubble = null;
let ready = false;
let busy = false;

let sid = '';
let stream = null;
let workspace = '';
let listed = []; // 현재 워크스페이스의 대화 목록
let folders = []; // 현재 워크스페이스에 속한 폴더
const inWorkspace = (cwd) => folders.some((f) => f.toLowerCase() === cwd.toLowerCase());

async function post(action, body) {
  const res = await fetch('/api/' + action, { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: JSON.stringify({ sid, ...body }) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    addMessage('error', data.error || '요청에 실패했습니다.');
    return null;
  }
  return res.json();
}

// 목록 항목이 하나씩 차례로 튀어나오고(들어가고) 하는 움직임. 다시 그릴 때가 아니라 열고 닫을 때만 부른다
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function cascade(nodes, open = true) {
  if (calm.matches) return;
  [...nodes].slice(0, 40).forEach((node, i) => {
    for (const old of node.getAnimations()) if (old.id === 'cascade') old.cancel();
    const away = { opacity: 0, translate: '-22px 6px', scale: '0.9' };
    const here = { opacity: 1, translate: '0 0', scale: '1' };
    const motion = node.animate(open ? [away, here] : [here, away], open
      ? { duration: 460, delay: Math.min(i, 16) * 40, easing: 'cubic-bezier(.3,1.7,.55,1)', fill: 'backwards' }
      : { duration: 170, delay: Math.min(i, 8) * 14, easing: 'ease-in' });
    motion.id = 'cascade';
  });
}
