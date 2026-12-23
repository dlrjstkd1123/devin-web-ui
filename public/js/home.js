// 첫 화면과 목록의 한 줄
function paint(node, name) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  node.style.background = `linear-gradient(135deg, hsl(${hue} 58% 52%), hsl(${(hue + 30) % 360} 56% 37%))`;
  node.textContent = name.split('-').slice(0, 2).map((w) => w[0]).join('');
  return node;
}
const cover = (name) => paint(el('div', 'cover'), name);

// 왼쪽 목록의 선 아이콘. 이름으로 종류를 고른다
const ICONS = {
  db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  design: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  browser: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>',
  sheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
  shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0ZM12 17v5"/>',
  spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 16v5M16.5 18.5h5"/>',
};
Object.assign(ICONS, {
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  terminal: '<path d="m4 17 6-5-6-5M12 19h8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  agent: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M2 13v2M22 13v2"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
});

// 글자 옆에 붙이는 선 아이콘 (탭, 파일, 위쪽 버튼)
function icon(kind) {
  const node = el('i', 'li');
  node.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind]}</svg>`;
  return node;
}

// 확장자로 파일 아이콘을 고른다
function fileIcon(name) {
  const ext = name.split('.').at(-1).toLowerCase();
  const kind = /^(js|jsx|ts|tsx|vue|java|py|c|h|cpp|cs|go|rs|php|rb|kt|sh|ps1|cmd|bat|html|css|scss|json|jsonc|xml|yml|yaml|toml|properties|gradle)$/.test(ext) ? 'code'
    : /^(sql|db)$/.test(ext) ? 'db' : /^(xls|xlsx|csv)$/.test(ext) ? 'sheet' : /^(md|txt|doc|docx|hwp|hwpx|pdf)$/.test(ext) ? 'doc' : /^(png|jpe?g|gif|webp|bmp|ico|svg)$/.test(ext) ? 'image' : 'file';
  return icon(kind);
}

const KINDS = [
  [/maria|oracle|postgres|mysql|sql|mybatis|erd|database|(^|-)db(-|$)/, 'db'],
  [/figma|publish|design|vue|layout/, 'design'],
  [/playwright|browser|chrome/, 'browser'],
  [/postman/, 'send'],
  [/excel|sheet/, 'sheet'],
  [/report|hwpx|doc|readme|guide/, 'doc'],
  [/secur|permission|secret|auth/, 'shield'],
  [/controller|impl|service|java|egov|code|api|file/, 'code'],
];
function lineIcon(cls, name) {
  const short = name.split(':').at(-1).toLowerCase();
  const kind = KINDS.find(([re]) => re.test(short))?.[1] || (cls.startsWith('mcp') ? 'plug' : 'spark');
  const node = el('i', 'ico');
  node.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind]}</svg>`;
  return node;
}

function listRow(cls, name, sub) {
  const row = el('div', 'row ' + cls);
  const text = el('div', 'txt');
  text.append(el('div', '', name), el('span', '', sub));
  row.append(cover(name), lineIcon(cls, name), text);
  return row;
}

function pickSkill(command) {
  $('input').value = `/${command} ` + $('input').value;
  $('input').focus();
}

const FAVORITES = window.TEAM?.favorites || []; // team.json 에서 온다

let recents = []; // 워크스페이스마다 마지막 대화
function renderRecent() {
  $('recenthead').hidden = !recents.length;
  $('recent').replaceChildren(...recents.map((item) => {
    const card = el('button', 'recent');
    card.type = 'button';
    const name = el('b', '');
    name.append(icon('folder'), item.name);
    const when = new Date(item.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    card.append(name, el('span', '', item.title), el('small', '', when));
    card.title = `${item.name}\n${item.title}\n이어서 하기`;
    card.onclick = () => openRecent(item);
    return card;
  }));
}
function renderHome() {
  $('home').hidden = $('chat').childElementCount > 0;
  $('shelf').replaceChildren();
  renderRecent();
  const names = [...skills.keys()].sort((a, b) => isTeam(b) - isTeam(a) || skillName(a).localeCompare(skillName(b)));
  const favorites = FAVORITES.map((n) => names.find((key) => skillName(key) === n)).filter(Boolean);
  $('favhead').hidden = !favorites.length;
  for (const key of favorites) {
    const info = skills.get(key), name = skillName(key);
    const card = el('div', 'album');
    card.append(cover(name), el('b', '', name), el('small', '', info.description));
    card.onclick = () => pickSkill(commandOf(key));
    $('shelf').append(card);
  }
  if (!skills.size) $('shelf').append(el('span', '', PANE || window.owner.size ? '위의 탭을 고르거나, 다른 쪽 탭을 여기로 끌어다 놓으세요' : '스킬을 불러오는 중…'));
}
