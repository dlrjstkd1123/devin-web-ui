// ERD 자동화 모달: 파일 → 설명 → 검토 → 완료 (새로 만들기 / 기존 ERD 수정)
const erdStates = new Map(); // 프로젝트(워크스페이스)마다 쓰던 내용을 남겨 둔다
const ERD_SOURCE = { term: ['용어정의서', 'ok'], word: ['단어 조합', 'ok'], gov: ['공공 표준 · 신규', 'bad'], new: ['AI 임의 생성', 'ai'], hand: ['직접', 'hand'] };
let erd = null; // 지금 화면에 띄운 프로젝트의 상태
let erdModelList = null; // 대화를 열지 않아도 고를 수 있는 모델 목록

// [종류, 이름, 확장자, 필수, 올리지 않을 때 안내]
const erdFiles = (mode) => [
  ['terms', '용어정의서', '.xlsx', true, '용어·단어·도메인 시트가 들어 있는 엑셀 파일'],
  mode === 'modify'
    ? ['base', '수정할 ERD', '.xml', true, 'ERwin 에서 XML 로 저장한 파일. 원본은 그대로 두고 새 파일로 저장합니다']
    : ['base', '기준 ERD (선택)', '.xml', false, '형식과 설정만 쓰고 안의 테이블은 비웁니다. 안 올리면 스킬의 기본 양식'],
];

async function erdCall(url, body) {
  const headers = { 'x-devin-ui': '1' };
  const res = await fetch(url, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청에 실패했습니다.');
  return data;
}

const erdSay = (text, bad) => { $('erdmsg').textContent = text || ''; $('erdmsg').classList.toggle('bad', Boolean(bad)); };
const erdButton = (text, click, cls) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = click; return b; };
// 다른 선택창과 같은 모양 (기본 select 대신). 아래 공간이 모자라면 위로 펼친다
const erdSelect = (options, value, change) => {
  const wrap = el('div', 'fsel erdsel');
  const head = el('button', 'fhead');
  head.type = 'button';
  head.setAttribute('aria-expanded', 'false');
  const label = el('span', '', options.find(([v]) => v === value)?.[1] ?? '');
  head.append(label);
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  for (const [v, text] of options) {
    const item = el('button', v === value ? 'on' : '', text);
    item.type = 'button';
    item.onclick = () => { closeMenus(); if (v === value) return; value = v; label.textContent = text; menu.querySelector('.on')?.classList.remove('on'); item.classList.add('on'); change(v); };
    menu.append(item);
  }
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
    if (!show) return;
    const rect = head.getBoundingClientRect(), box = (head.closest('dialog') || document.body).getBoundingClientRect();
    menu.classList.toggle('up', box.bottom - rect.bottom < 280 && rect.top - box.top > box.bottom - rect.bottom);
    menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  wrap.append(head, menu);
  return wrap;
};
const erdInput = (value, change, cls, hint) => {
  const i = el('input', cls);
  i.value = value;
  i.placeholder = hint || '';
  i.spellcheck = false;
  i.onchange = () => change(i.value.trim());
  return i;
};
const erdSwitch = (on, change) => {
  const box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  box.onchange = () => change(box.checked);
  return box;
};

// 안쪽에서는 공통 타입(varchar, int …)으로 다루고, 화면에는 고른 DBMS 의 타입 이름으로 보여 준다.
// ERD 파일은 스킬이 DBMS 에 맞게 바꿔 만든다.
const ERD_TYPES = {
  oracle: { varchar: (a) => `varchar2${a}`, char: (a) => `char${a}`, int: () => 'number(10)', bigint: () => 'number(19)', numeric: (a) => `number${a}`, decimal: (a) => `number${a}`, date: () => 'date', datetime: () => 'date', timestamp: () => 'timestamp', text: () => 'clob', longtext: () => 'clob', clob: () => 'clob' },
  postgresql: { int: () => 'integer', datetime: () => 'timestamp', longtext: () => 'text', clob: () => 'text' },
};
const erdTypeParts = (type) => /^\s*([a-z0-9]+)\s*(\(.*\))?\s*$/i.exec(type || '') || [];
function erdShowType(type, dbms) {
  const [, kind = '', args = ''] = erdTypeParts(type);
  const map = ERD_TYPES[dbms];
  return map?.[kind.toLowerCase()] ? map[kind.toLowerCase()](args) : type;
}
// 화면에 쓴 DBMS 타입 이름을 공통 타입으로 되돌린다 (varchar2(50) → varchar(50), number(10) → numeric(10))
function erdStoreType(text) {
  const [, kind = '', args = ''] = erdTypeParts(text);
  const back = { varchar2: 'varchar', nvarchar2: 'varchar', number: 'numeric', integer: 'int' }[kind.toLowerCase()];
  return back ? `${back}${args}` : text.toLowerCase();
}

// ---------------------------------------------------------------- 준비
async function erdStatus(state) {
  try {
    state.status = await erdCall(`/erd?ws=${encodeURIComponent(state.ws)}`);
    await erdLoadBase(state);
  } catch (error) {
    erdSay(error.message, true);
  }
  if (erd === state) erdRender();
}

// 올린 기준 ERD 안의 테이블과 공통 컬럼(PK 접두·감사컬럼)을 읽는다
async function erdLoadBase(state) {
  const base = state.status?.files?.base;
  const key = base ? `${base.name}|${base.size}` : '';
  if (state.baseKey === key) return;
  state.baseKey = key;
  state.existing = null;
  state.rules = null;
  state.rulesNote = '';
  state.detected = null;
  if (!base) return;
  const data = await erdCall(`/erdtables?ws=${encodeURIComponent(state.ws)}`).catch((error) => { erdSay(error.message, true); return {}; });
  state.existing = data.tables || null;
  // 올린 ERD 의 타입 방식에 DBMS 를 맞춘다 (직접 고른 적이 없을 때)
  state.detected = data.dbms || null;
  if (state.detected && !state.dbmsPicked) state.dbms = state.detected;
  state.rules = data.profile ? JSON.parse(JSON.stringify(data.profile)) : null;
  state.rulesNote = data.profile ? '' : '공통 컬럼을 찾지 못해 스킬의 기본 규칙(CHA-IN)을 씁니다.';
}

function openErd() {
  const ws = workspace || '';
  if (!erdStates.has(ws)) erdStates.set(ws, { ws, step: 0, mode: 'new', dbms: 'mariadb', model: '', text: '', open: true });
  erd = erdStates.get(ws);
  $('erdproject').textContent = ws.split(/[\\/]/).at(-1).replace(/\.code-workspace$/i, '');
  erdSay('');
  $('erdmodal').showModal();
  erdRender();
  erdStatus(erd);
  if (!erdModelList) erdCall('/api/erdModels', {}).then((r) => { erdModelList = r.list; if (erd?.step === 1) erdRender(); }).catch(() => {});
}

// ① 파일
async function erdUpload(state, kind, file) {
  if (!file) return;
  erdSay(`${file.name} 올리는 중…`);
  const res = await fetch(`/erdfile?ws=${encodeURIComponent(state.ws)}&kind=${kind}&name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'x-devin-ui': '1' }, body: file }).catch(() => null);
  if (!res?.ok) return erdSay((await res?.json().catch(() => ({})))?.error || '파일을 올리지 못했습니다. (30MB 까지)', true);
  erdSay('');
  if (kind === 'base') { state.draft = null; state.result = null; }
  erdStatus(state);
}

// 한 줄 "물리명 | 논리명 | 타입" 을 규칙 한 칸으로
const ruleLine = (r) => `${r.physical} | ${r.logical} | ${r.dtype}`;
function parseRule(line) {
  const [physical, logical, dtype] = line.split(/[|,\t]/).map((s) => s.trim());
  return /^[a-z][a-z0-9_]*$/.test(physical || '') ? { physical, logical: logical || physical, dtype: (dtype || 'varchar(100)').toLowerCase() } : null;
}

function erdRulesPanel(body) {
  const state = erd;
  const panel = el('section', 'erdrules');
  const head = el('div', 'erdrhead');
  head.append(el('b', '', '이 ERD 의 공통 컬럼'), erdButton(state.editRules ? '닫기' : '직접 고치기', () => { state.editRules = !state.editRules; erdRender(); }, 'erdadd'));
  panel.append(head);
  const rules = state.rules;
  if (!rules) {
    panel.append(el('p', 'erdnote', state.rulesNote || '스킬의 기본 규칙(CHA-IN)을 씁니다: sys_clss_cd 와 감사컬럼 8개'));
  } else {
    const chips = el('div', 'erdchips');
    chips.append(el('span', 'erdchip key', rules.prefix ? `PK ${rules.prefix.physical}` : 'PK 접두 없음'));
    for (const a of rules.audit) chips.append(el('span', 'erdchip', a.physical));
    if (!rules.audit.length) chips.append(el('span', 'erdchip', '감사컬럼 없음'));
    panel.append(chips, el('p', 'erdnote', '모든 새 테이블에 이 컬럼들이 자동으로 들어가고, AI 는 이 컬럼을 만들지 않습니다.'));
  }
  if (state.editRules) {
    const prefix = erdInput(rules?.prefix ? ruleLine(rules.prefix) : '', (v) => { state.rules ||= { prefix: null, audit: [] }; state.rules.prefix = parseRule(v); erdRender(); }, '', '모든 테이블 PK 에 붙는 컬럼: 물리명 | 논리명 | 타입 (없으면 비움)');
    const audit = el('textarea');
    audit.value = (rules?.audit || []).map(ruleLine).join('\n');
    audit.placeholder = '감사컬럼을 한 줄에 하나씩, 테이블 맨 끝 순서대로\n물리명 | 논리명 | 타입';
    audit.onchange = () => { state.rules ||= { prefix: null, audit: [] }; state.rules.audit = audit.value.split('\n').map(parseRule).filter(Boolean); erdRender(); };
    panel.append(prefix, audit);
  }
  body.append(panel);
}

function erdFilesStep(body) {
  const state = erd, status = state.status;
  const mode = el('div', 'erdmode');
  for (const [value, label, hint] of [['new', '새로 만들기', '설명으로 새 ERD 를 만듭니다'], ['modify', '기존 ERD 수정', '올린 ERD 에 테이블·컬럼을 추가·변경합니다']]) {
    const b = erdButton(label, () => {
      if (state.mode === value) return;
      state.mode = value;
      state.draft = null;
      state.result = null;
      erdRender();
    }, state.mode === value ? 'on' : '');
    b.append(el('small', '', hint));
    mode.append(b);
  }
  body.append(mode);
  const zones = el('div', 'erdzones');
  for (const [kind, label, ext, required, hint] of erdFiles(state.mode)) {
    const file = status?.files?.[kind];
    const zone = el('div', `erdzone${file ? ' has' : ''}`);
    zone.tabIndex = 0;
    const pick = el('input');
    pick.type = 'file';
    pick.accept = ext;
    pick.hidden = true;
    pick.onchange = () => erdUpload(state, kind, pick.files[0]);
    zone.append(el('b', '', label),
      el('span', `erdfile${file ? ' erddot ok' : ''}`, file ? file.name : `${ext} 끌어다 놓기 또는 누르기`),
      el('small', '', file ? `${Math.ceil(file.size / 1024)}KB` : hint), pick);
    if (kind === 'terms' && file && status.counts) zone.append(el('small', status.counts.terms + status.counts.words ? 'erdcount' : 'erdcount bad', status.counts.terms + status.counts.words ? `용어 ${status.counts.terms.toLocaleString()}개 · 단어 ${status.counts.words.toLocaleString()}개 읽음` : '읽을 수 있는 시트가 없습니다 (열 이름: 용어명·영문약어)'));
    if (kind === 'base' && file && state.existing) zone.append(el('small', 'erdcount', `테이블 ${state.existing.length.toLocaleString()}개 읽음`));
    if (file) {
      const remove = erdButton('✕', async (e) => {
        e.stopPropagation();
        await erdCall('/api/erdRemove', { ws: state.ws, kind }).catch((error) => erdSay(error.message, true));
        if (kind === 'base') { state.draft = null; state.result = null; }
        erdStatus(state);
      }, 'erdx');
      remove.title = '이 파일 빼기';
      zone.append(remove);
    }
    zone.onclick = (e) => { if (e.target !== pick) pick.click(); };
    zone.onkeydown = (e) => { if (e.key === 'Enter') pick.click(); };
    zone.ondragover = (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.add('over'); };
    zone.ondragleave = () => zone.classList.remove('over');
    zone.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('over'); erdUpload(state, kind, e.dataTransfer.files[0]); };
    zones.append(zone);
  }
  body.append(zones);
  if (status?.files?.base) erdRulesPanel(body);
  if (!status) return body.append(el('p', 'erdnote', '이 PC 의 환경을 확인하는 중…'));
  const erwinVersion = status.erwin?.match(/r?(\d+\.\d+)[\\/]ERwin\.exe$/i)?.[1];
  const checks = [
    ['ERD 스킬', status.skill, '설치됨', '없음'],
    ['Python', status.python, '설치됨', '없음'],
    ['openpyxl', status.openpyxl, '설치됨', '없음'],
    ['ERwin', Boolean(status.erwin), erwinVersion ? `${erwinVersion} 버전` : '설치됨', '없음'],
  ];
  const ready = el('div', 'erdready');
  for (const [name, ok, yes, no] of checks) {
    const item = el('div', ok ? 'ok' : 'bad');
    item.append(el('b', 'erddot', name), el('small', '', ok ? yes : no));
    ready.append(item);
  }
  body.append(ready);
  if (!status.skill) body.append(el('p', 'erdnote bad', '팀 플러그인의 erwin-erd-generator 스킬이 필요합니다.'));
  else if (!status.python) body.append(el('p', 'erdnote bad', status.error || 'Python 3.9 이상을 설치해 주세요.'));
  else if (!status.openpyxl) body.append(el('p', 'erdnote bad', '터미널에서 pip install openpyxl 을 실행해 주세요.'));
  else if (!status.erwin) body.append(el('p', 'erdnote', 'ERwin 이 없어도 XML 은 만들 수 있고, 열기만 되지 않습니다.'));
}

// ② 설명
function erdDescribeStep(body) {
  const row = el('div', 'erdrow');
  const dbms = el('label', '', 'DBMS');
  dbms.append(erdSelect([['mariadb', 'MariaDB'], ['mysql', 'MySQL'], ['oracle', 'Oracle'], ['postgresql', 'PostgreSQL']], erd.dbms, (v) => { erd.dbms = v; erd.dbmsPicked = true; erdRender(); }));
  const model = el('label', '', '초안을 만들 모델');
  const list = erdModelList || choices(option('model')).map((o) => ({ value: o.value, name: o.name }));
  model.append(erdSelect([['', '무료 모델 (자동)'], ...list.map((o) => [o.value, `${o.name}${isFree(prices[o.value]) ? ' · 무료' : ''}`])], erd.model, (v) => { erd.model = v; }));
  row.append(dbms, model);
  const modify = erd.mode === 'modify';
  const text = el('textarea');
  text.id = 'erdtext';
  text.value = erd.text;
  text.placeholder = modify
    ? '무엇을 바꿀지 적어 주세요.\n예) 회원 테이블에 마지막 로그인 일시를 추가하고, 게시글에 첨부파일 개수 컬럼을 넣어 줘. 알림 테이블을 새로 만들어서 회원과 연결해 줘.'
    : '어떤 기능인지 평소 말하듯이 적어 주세요.\n예) 게시판을 만들 거야. 게시글에는 제목, 내용, 조회수가 있고 댓글과 첨부파일이 여러 개 달려.';
  text.oninput = () => { erd.text = text.value; erdButtons(); };
  const auto = erd.rules ? [erd.rules.prefix?.physical, erd.rules.audit.length && `감사컬럼 ${erd.rules.audit.length}개`].filter(Boolean).join('와 ') : 'sys_clss_cd 와 감사컬럼 8개';
  body.append(row, text, el('p', 'erdnote', `${auto || '공통 컬럼'} 은(는) 자동으로 들어가니 적지 않아도 됩니다.`));
  if (modify) body.append(el('p', 'erdnote', `기존 테이블 ${erd.existing?.length ?? 0}개를 AI 에게 보여 주고, 설명과 관련 있는 테이블은 컬럼까지 알려 줍니다. 요청하지 않은 기존 컬럼은 바꾸지 않습니다.`));
  const names = { oracle: 'Oracle', mariadb: 'MariaDB' };
  if (erd.detected) {
    body.append(erd.dbms === erd.detected
      ? el('p', 'erdnote', `올린 ERD 의 컬럼 타입이 ${names[erd.detected]} 방식이라 DBMS 를 ${names[erd.detected]} 로 맞췄습니다.`)
      : el('p', 'erdnote bad', `올린 ERD 는 ${names[erd.detected]} 방식인데 다른 DBMS 를 골랐습니다. 새 컬럼의 타입이 기존 컬럼과 달라질 수 있습니다.`));
  } else if (erd.dbms !== 'mariadb') {
    body.append(el('p', 'erdnote bad', '기본 양식이 MariaDB 방식이라 다른 DBMS 는 ERwin 에서 열어 확인해야 합니다.'));
  }
}

async function erdDraft() {
  const state = erd;
  state.rid = Math.random().toString(36).slice(2);
  state.busy = Date.now();
  state.timer = setInterval(() => { if (erd === state) erdSay(`초안을 만드는 중… ${Math.round((Date.now() - state.busy) / 1000)}초`); }, 1000);
  erdSay('초안을 만드는 중…');
  erdButtons();
  try {
    const result = await erdCall('/api/erdDraft', { ws: state.ws, description: state.text, dbms: state.dbms, model: state.model, rid: state.rid, mode: state.mode, rules: state.rules });
    if (!result.cancelled) {
      state.draft = { tables: result.tables, relations: result.relations, changes: result.changes || [] };
      state.dropOk = false;
      state.step = 2;
    }
    const k = result.kinds;
    if (erd === state && result.absent?.length) { erdSay(`설명에 적은 ${result.absent.map((n) => `'${n}'`).join(', ')} 이(가) 초안에 없습니다. 표에서 직접 추가해 주세요.`, true); } else if (erd === state) erdSay(result.cancelled ? '취소했습니다.' : `${result.model} · 용어정의서 ${k.term} · 단어 조합 ${k.word} · 신규(공공 표준) ${k.gov} · 신규(확인 필요) ${k.new}${result.snapped ? ` · 용어 이름으로 맞춤 ${result.snapped}` : ''}. 표에서 바로 고치세요.`);
  } catch (error) {
    if (erd === state) erdSay(error.message, true);
    erdStatus(state);
  }
  clearInterval(state.timer);
  state.busy = 0;
  if (erd === state) erdRender();
}

// ③ 검토
const erdItems = () => [...(erd.draft?.tables || []).flatMap((t) => [t, ...t.columns]), ...(erd.draft?.changes || []).flatMap((c) => c.add)];
const erdPending = () => erdItems().filter((x) => x.source === 'new');
const erdDrops = () => (erd.draft?.changes || []).reduce((n, c) => n + c.drop.length, 0);

// 이름을 바꾸면 표준에서 물리명을 다시 찾는다
async function erdRename(item, name) {
  const state = erd;
  if (!name || name === item.name) return erdRender();
  const before = item.name;
  item.name = name;
  item.snappedFrom = undefined;
  if (item.columns) for (const r of state.draft.relations) for (const side of ['parent', 'child']) if (r[side] === before) r[side] = name;
  try {
    const [found] = (await erdCall('/api/erdResolve', { ws: state.ws, names: [name] })).results;
    Object.assign(item, { physical: found.physical, source: found.source, detail: found.detail, similar: found.similar });
    if (found.dtype && !item.columns) item.type = found.dtype;
  } catch (error) {
    erdSay(error.message, true);
  }
  if (erd === state) erdRender();
}

function erdBadge(item) {
  const [label, cls] = ERD_SOURCE[item.source] || ERD_SOURCE.hand;
  const box = el('span', 'erdsrc');
  const badge = el('span', `erdbadge ${cls}`, label);
  badge.title = item.detail || '';
  box.append(badge);
  if (item.notInDescription && item.columns === undefined && !item.snappedFrom) { const tag = el('span', 'erdsnap off', '설명에 없음'); tag.title = '설명에 적지 않은 이름입니다. AI 가 추가하거나 바꾼 컬럼일 수 있으니 확인해 주세요'; box.append(tag); }
  if (item.snappedFrom) {
    const tag = el('button', 'erdsnap', '되돌리기');
    tag.type = 'button';
    tag.title = `AI 가 지은 '${item.snappedFrom}' 을(를) 같은 단어를 다른 순서로 쓴 용어정의서 이름으로 바꿨습니다. 누르면 원래 이름으로 돌아갑니다`;
    tag.onclick = () => erdRename(item, item.snappedFrom);
    box.append(tag);
  }
  if (item.source === 'new') box.append(erdButton('확정', () => { item.was = 'new'; item.source = 'hand'; item.wasNew = true; erdRender(); }, 'erdok'));
  // 용어정의서에 비슷한 이름이 있으면 고를 수 있게
  if (item.source !== 'term' && item.similar?.length) {
    box.append(erdSelect([['', `비슷한 용어 (${item.similar.length})`], ...item.similar.map((s) => [s.name, `${s.name} = ${s.abbr}`])], '', (v) => v && erdRename(item, v)));
  }
  return box;
}

const erdPhysical = (item, cls) => erdInput(item.physical, (v) => {
  item.wasNew ||= item.source === 'new' || item.source === 'gov';
  if (item.source === 'gov' || item.source === 'new') item.was = item.source;
  item.physical = v.toLowerCase();
  item.source = 'hand';
  erdRender();
}, cls, '물리명');

// 부모에게서 내려오는 키 (조상까지)
function erdInherited(table, seen = new Set()) {
  const out = [];
  for (const r of erd.draft.relations) {
    if (r.child !== table.name || seen.has(r.parent)) continue;
    seen.add(r.parent);
    const parent = erd.draft.tables.find((t) => t.name === r.parent);
    if (parent) out.push(...erdInherited(parent, seen), ...parent.columns.filter((c) => c.pk).map((c) => `${c.physical} (${parent.name})`));
    else {
      const old = erd.existing?.find((t) => t.name === r.parent);
      if (old) out.push(...old.columns.filter((c) => c.pk).map((c) => `${c.physical} (${old.name})`));
    }
  }
  return out;
}

// 컬럼 표 (새 테이블, 기존 테이블에 추가할 컬럼이 같이 쓴다)
function erdColumnGrid(list, canPk) {
  const grid = el('div', 'erdgrid erdnewcols'); // 새로 생기는 컬럼은 파란색
  for (const title of ['논리명', '물리명', '타입', canPk ? 'PK' : '', '필수', '출처', '']) grid.append(el('small', '', title));
  list.forEach((col, ci) => {
    // 토글은 화면을 다시 그리지 않고 그 자리에서 움직여야 부드럽다
    const nn = erdSwitch(col.nn, (on) => { col.nn = on; });
    grid.append(erdInput(col.name, (v) => erdRename(col, v), '', '논리명'), erdPhysical(col), erdInput(erdShowType(col.type, erd.dbms), (v) => { col.type = erdStoreType(v); }, '', '자동'),
      canPk ? erdSwitch(col.pk, (on) => { col.pk = on; if (on) { col.nn = true; nn.checked = true; } }) : el('span'),
      nn, erdBadge(col), erdButton('✕', () => { list.splice(ci, 1); erdRender(); }, 'erddel'));
  });
  return grid;
}

function erdNewTables(body) {
  const { tables, relations } = erd.draft;
  tables.forEach((table, ti) => {
    const card = el('section', 'erdtable erdnew'); // 새 테이블은 통째로 파란색
    const head = el('div', 'erdthead');
    head.append(erdInput(table.name, (v) => erdRename(table, v), 'erdlogical', '테이블 이름'), erdPhysical(table, 'erdphys'), erdBadge(table),
      erdButton('테이블 삭제', () => {
        tables.splice(ti, 1);
        erd.draft.relations = relations.filter((r) => r.parent !== table.name && r.child !== table.name);
        erdRender();
      }, 'erddel'));
    card.append(head, erdColumnGrid(table.columns, true));
    const inherited = erdInherited(table);
    const auto = erd.rules ? [erd.rules.prefix?.physical, erd.rules.audit.length && `감사컬럼 ${erd.rules.audit.length}개`].filter(Boolean).join(' · ') : 'sys_clss_cd · 감사컬럼 8개';
    card.append(el('p', 'erdauto', `자동 추가: ${inherited.length ? `부모 키 ${inherited.join(', ')} · ` : ''}${auto}`),
      erdButton('+ 컬럼', () => { table.columns.push({ name: '', physical: '', type: '', pk: false, nn: false, source: 'hand' }); erdRender(); }, 'erdadd'));
    body.append(card);
  });
  body.append(erdButton('+ 새 테이블', () => {
    tables.push({ name: `새 테이블 ${tables.length + 1}`, physical: '', source: 'hand', columns: [{ name: '', physical: '', type: 'int', pk: true, nn: true, source: 'hand' }] });
    erdRender();
  }, 'erdadd'));
}

// 기존 테이블의 변경: 추가(초록)·변경(파랑)·삭제(빨강)
function erdChangeCard(change, ci) {
  const table = erd.existing?.find((t) => t.physical === change.physical);
  const card = el('section', 'erdtable erdold');
  const head = el('div', 'erdthead');
  head.append(el('b', 'erdlogical', change.table), el('span', 'erdphysro', change.physical), el('span', 'erdbadge hand', '기존'),
    erdButton('변경 취소', () => { erd.draft.changes.splice(ci, 1); erdRender(); }, 'erddel'));
  card.append(head);
  if (change.add.length) { card.append(el('small', 'erdkind add', `추가 ${change.add.length}`), erdColumnGrid(change.add, false)); }
  if (change.update.length) {
    card.append(el('small', 'erdkind mod', `변경 ${change.update.length}`));
    change.update.forEach((u, i) => {
      const row = el('div', 'erdupd');
      row.append(el('span', '', `${u.column} (${u.physical})`), el('span', 'erdfrom', u.from), el('span', '', '→'), erdInput(erdShowType(u.type, erd.dbms), (v) => { u.type = erdStoreType(v); }, '', '새 타입'),
        erdButton('되돌리기', () => { change.update.splice(i, 1); erdRender(); }, 'erddel'));
      card.append(row);
    });
  }
  if (change.drop.length) {
    card.append(el('small', 'erdkind del', `삭제 ${change.drop.length}`));
    change.drop.forEach((d, i) => {
      const row = el('div', 'erdupd erddrop');
      row.append(el('span', '', `${d.column} (${d.physical})`), erdButton('되돌리기', () => { change.drop.splice(i, 1); erd.dropOk = false; erdRender(); }, 'erddel'));
      card.append(row);
    });
  }
  const tools = el('div', 'erdtools');
  tools.append(erdButton('+ 컬럼 추가', () => { change.add.push({ name: '', physical: '', type: '', pk: false, nn: false, source: 'hand' }); erdRender(); }, 'erdadd'),
    erdButton(change.open ? '기존 컬럼 접기' : `기존 컬럼 ${table?.columns.length ?? 0}개 보기`, () => { change.open = !change.open; erdRender(); }, 'erdadd'));
  card.append(tools);
  if (change.open && table) {
    const list = el('div', 'erdexisting');
    for (const c of table.columns) {
      const row = el('div', 'erdcolrow');
      row.append(el('span', '', c.name), el('span', 'erdphysro', c.physical), el('span', 'erdfrom', c.type), el('span', 'erdkeys', [c.pk && 'PK', c.fk && 'FK'].filter(Boolean).join(' ')));
      const common = c.physical === erd.rules?.prefix?.physical || erd.rules?.audit.some((a) => a.physical === c.physical); // 공통 컬럼은 건드리지 않는다
      const blank = () => row.append(el('span'), el('span')); // 버튼 칸은 항상 두 칸: 줄마다 위치가 같게
      if (c.fk || common) blank();
      else {
        const taken = change.update.some((u) => u.physical === c.physical), dropped = change.drop.some((d) => d.physical === c.physical);
        row.append(erdButton('타입 변경', () => { if (!taken) change.update.push({ column: c.name, physical: c.physical, from: c.type, type: c.type }); erdRender(); }, 'erdadd'));
        row.append(c.pk ? el('span') : erdButton('삭제', () => { if (!dropped) change.drop.push({ column: c.name, physical: c.physical }); erd.dropOk = false; erdRender(); }, 'erddel'));
      }
      list.append(row);
    }
    card.append(list);
  }
  return card;
}

function erdReviewStep(body) {
  const modify = erd.mode === 'modify';
  // 용어정의서에 없어서 공공 표준단어에서 가져온 것은 용어정의서에 새로 추가해야 하는 항목이다
  const legend = el('div', 'erdlegend');
  const items = erdItems();
  const count = (test) => items.filter(test).length;
  const govN = count((x) => x.source === 'gov' || (x.wasNew && x.source === 'hand' && x.was === 'gov'));
  const aiN = count((x) => x.source === 'new' || (x.wasNew && x.source === 'hand' && x.was !== 'gov'));
  for (const [cls, text] of [
    ['ok', '용어정의서에서 나온 것 (용어, 단어 조합)'],
    ['bad', `공공 표준단어에서 가져온 신규 — 용어정의서에 추가 필요${govN ? ` · ${govN}개` : ''}`],
    ['ai', `AI 가 임의로 만든 이름 — 반드시 확인·확정${aiN ? ` · ${aiN}개` : ''}`],
  ]) {
    const row = el('span', '', text);
    row.prepend(el('span', `erdsdot ${cls}`));
    legend.append(row);
  }
  body.append(legend);
  const { tables, relations, changes } = erd.draft;
  if (modify) {
    body.append(el('h4', 'erdsection', '기존 테이블 변경'));
    changes.forEach((c, i) => body.append(erdChangeCard(c, i)));
    const free = (erd.existing || []).filter((t) => !changes.some((c) => c.physical === t.physical));
    if (free.length) body.append(erdSelect([['', '+ AI 가 놓친 기존 테이블도 직접 고치기'], ...free.map((t) => [t.physical, `${t.name} [${t.physical}]`])], '', (v) => {
      const t = free.find((x) => x.physical === v);
      if (t) { changes.push({ table: t.name, physical: t.physical, add: [], update: [], drop: [], open: true }); erdRender(); }
    }));
    body.append(el('h4', 'erdsection', '새 테이블'));
  }
  erdNewTables(body);

  const box = el('section', 'erdtable');
  box.append(el('b', '', '관계 (부모 → 자식)'));
  const names = [...tables.map((t) => [t.name, t.name]), ...(modify ? (erd.existing || []).map((t) => [t.name, `${t.name} · 기존`]) : [])];
  relations.forEach((r, i) => {
    const row = el('div', 'erdrel');
    row.append(erdSelect(names, r.parent, (v) => { r.parent = v; erdRender(); }), el('span', '', '→'), erdSelect(names, r.child, (v) => { r.child = v; erdRender(); }),
      erdButton('✕', () => { relations.splice(i, 1); erdRender(); }, 'erddel'));
    box.append(row);
  });
  if (names.length > 1) box.append(erdButton('+ 관계', () => { relations.push({ parent: names[0][0], child: names[1][0] }); erdRender(); }, 'erdadd'));
  body.append(box);

  const open = el('label', 'erdopen');
  open.append(erdSwitch(erd.open, (on) => { erd.open = on; }), '만든 뒤 ERwin 에서 바로 열기');
  body.append(open);
}

async function erdGenerate() {
  const state = erd;
  state.busy = Date.now();
  erdSay('ERD 를 만들고 검증하는 중…');
  erdButtons();
  try {
    const { tables, relations, changes } = state.draft;
    const newWords = erdItems().filter((x) => x.wasNew || x.source === 'gov').map((x) => ({ word: x.name, suggested_abbr: x.physical, table: Boolean(x.columns) }));
    state.result = await erdCall('/api/erdGenerate', { ws: state.ws, dbms: state.dbms, mode: state.mode, tables, changes, relations, newWords, open: state.open, rules: state.rules });
    Object.assign(state, { newWords, added: null, round: '' });
    state.step = 3;
    if (erd === state) erdSay('');
  } catch (error) {
    if (erd === state) erdSay(error.message, true);
    erdStatus(state);
  }
  state.busy = 0;
  if (erd === state) erdRender();
}

// 용어정의서에 없는 항목을 채운 복사본을 만들어 내려받는다
async function erdAddTerms(state, button) {
  if (!state.author) return erdSay('개정이력에 적을 작성자 이름을 넣어 주세요.', true);
  button.disabled = true;
  erdSay('용어정의서에 넣는 중…');
  try {
    state.added = await erdCall('/api/erdTerms', { ws: state.ws, dir: state.result.dir, words: state.newWords, round: state.round, author: state.author });
    await erdDownload(state.added.file);
    if (erd === state) erdSay('내려받았습니다.');
  } catch (error) { if (erd === state) erdSay(error.message, true); }
  if (erd === state) erdRender();
}
async function erdDownload(file) {
  const res = await fetch('/erdfile?path=' + encodeURIComponent(file), { headers: { 'x-devin-ui': '1' } });
  if (!res.ok) throw new Error('파일을 내려받지 못했습니다.');
  const link = el('a');
  link.href = URL.createObjectURL(await res.blob());
  link.download = file.split(/[\\/]/).at(-1);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
function erdTermsBox(state) {
  const box = el('section', 'erdtable erdterms');
  const row = el('div', 'erdrow');
  const round = erdInput(state.round, (v) => { state.round = v; state.added = null; }, 'erdround', '제정차수 (비우면 최신)');
  state.author ??= localStorage.getItem('erdauthor') || '';
  const author = erdInput(state.author, (v) => { state.author = v; state.added = null; localStorage.setItem('erdauthor', v); }, 'erdauthor', '작성자 이름');
  const button = erdButton('용어정의서에 넣어서 내려받기', () => erdAddTerms(state, button), 'primary');
  row.append(round, author, button);
  const names = (table) => new Set(state.newWords.filter((w) => w.table === table).map((w) => w.word)).size;
  const title = [names(false) && `용어정의서에 없는 컬럼 ${names(false)}건`, names(true) && `테이블 이름 ${names(true)}건은 단어만 넣습니다`].filter(Boolean).join(' · ');
  box.append(el('b', '', title), row);
  const done = state.added;
  if (!done) return box;
  const line = (label, list) => list.length && box.append(el('p', 'erdnote', `${label}: ${list.join(', ')}`));
  box.append(el('p', 'erdnote', `용어 ${done.terms.length}건 · 단어 ${done.words.length}건을 ${done.round}로 넣었습니다. 설명·도메인 칸은 비어 있습니다.`));
  if (done.history) line('개정이력', [`${done.history.no}번 ${done.history.date} '${done.history.text}' (${done.history.author})`]);
  line('개정이력은 적지 못함', done.historyError ? [done.historyError] : []);
  line('용어', done.terms.map((t) => `${t.name} = ${t.abbr}`));
  line('단어', done.words.map((w) => `${w.name} = ${w.abbr}`));
  line('약어가 임시값(NEW_…)이라 넣지 않음. 검토 화면에서 약어를 고쳐 주세요', done.temp);
  line('이미 있어 건너뜀', done.exists);
  line('약어를 알 수 없어 단어 시트에는 넣지 않음', done.unknown);
  line('확인 필요 (다른 용어와 같은 약어)', done.sameAbbr);
  return box;
}

// ④ 완료
function erdDoneStep(body) {
  const { ok, dir, xml, files, problems, opened } = erd.result;
  body.append(el('h3', `erddot ${ok ? 'ok' : 'bad'}`, ok ? '구조 검증을 통과했습니다' : '검증에서 오류가 나왔습니다'));
  body.append(el('p', 'erdnote', opened ? 'ERwin 을 열었습니다. 경고 없이 열렸는지 확인해 주세요.' : 'ERwin 에서 실제로 열리는지는 아직 확인하지 않았습니다.'));
  if (erd.mode === 'modify') body.append(el('p', 'erdnote', '올린 원본 파일은 바뀌지 않았고, 수정본은 새 파일로 저장됐습니다.'));
  const list = el('ul', 'erdfiles');
  for (const file of files) list.append(el('li', '', file));
  body.append(list, el('p', 'erdnote', dir));
  if (erd.newWords?.length) body.append(erdTermsBox(erd));
  if (problems.length) body.append(el('pre', 'erdproblems', problems.join('\n')));
  const row = el('div', 'erdrow');
  if (ok) row.append(erdButton('ERwin 에서 열기', () => erdCall('/api/erdOpen', { file: xml }).then(() => erdSay('ERwin 을 열었습니다.'), (e) => erdSay(e.message, true))));
  row.append(erdButton('폴더 열기', () => erdCall('/api/erdFolder', { dir }).catch((e) => erdSay(e.message, true))));
  body.append(row);
}

const ERD_STEPS = [erdFilesStep, erdDescribeStep, erdReviewStep, erdDoneStep];

// 지금 단계에서 갈 수 있는 곳
function erdReady(step) {
  const s = erd.status;
  const files = Boolean(s?.python && s.openpyxl && s.files.terms && (erd.mode !== 'modify' || (s.files.base && erd.existing)));
  return [true, files, files && Boolean(erd.draft), Boolean(erd.result)][step];
}

function erdButtons() {
  const prev = $('erdprev'), next = $('erdnext');
  const review = erd.step === 2;
  const pending = review ? erdPending().length : 0;
  const drops = review ? erdDrops() : 0;
  const empty = review && !erd.draft.tables.length && !erd.draft.changes.length;
  prev.hidden = erd.step === 0 && !erd.busy;
  prev.textContent = erd.busy && erd.step === 1 ? '취소' : '이전';
  prev.disabled = Boolean(erd.busy) && erd.step !== 1;
  const make = erd.mode === 'modify' ? '수정본 만들기' : 'ERD 만들기';
  next.textContent = ['다음', erd.draft ? '초안 다시 만들기' : '초안 만들기', pending ? `신규 약어 ${pending}개 확정 필요` : drops && !erd.dropOk ? `컬럼 ${drops}개 삭제 포함 · 눌러서 확인` : make, '새로 만들기'][erd.step];
  next.classList.toggle('danger', Boolean(drops && !erd.dropOk && !pending));
  next.disabled = Boolean(erd.busy) || (erd.step === 0 && !erdReady(1)) || (erd.step === 1 && !erd.text.trim()) || (review && (pending > 0 || empty));
  $('erdconfirm')?.remove();
  if (pending > 1) {
    const all = erdButton('모두 확정', () => { for (const x of erdPending()) { x.was = 'new'; x.source = 'hand'; x.wasNew = true; } erdRender(); });
    all.id = 'erdconfirm';
    prev.before(all);
  }
}

function erdRender() {
  const body = $('erdbody');
  const top = body.scrollTop, same = body.dataset.step === String(erd.step);
  [...$('erdsteps').children].forEach((li, i) => {
    li.className = i === erd.step ? 'on' : erdReady(i) ? 'can' : '';
    li.onclick = () => { if (!erd.busy && erdReady(i)) { erd.step = i; erdSay(''); erdRender(); if (i === 0) erdStatus(erd); } };
  });
  body.replaceChildren();
  body.dataset.step = erd.step;
  ERD_STEPS[erd.step](body);
  body.scrollTop = same ? top : 0;
  erdButtons();
}

registerTool({ name: 'ERD 만들기', hint: '새 ERD 를 만들거나 기존 ERD 를 수정', open: openErd });
$('erdclose').onclick = () => dropClose($('erdmodal'));
// Esc 도 닫기 버튼과 같은 움직임으로
$('erdmodal').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dropClose($('erdmodal')); } });
$('erdmodal').addEventListener('cancel', (e) => { e.preventDefault(); dropClose($('erdmodal')); });
// 닫으면 처음부터: 쓰던 내용과 올린 파일을 모두 비운다 (만드는 중이면 멈춘다)
$('erdmodal').onclose = () => {
  const state = erd;
  if (!state) return;
  erdStates.delete(state.ws);
  clearInterval(state.timer);
  if (state.busy && state.rid) erdCall('/api/rewriteCancel', { rid: state.rid }).catch(() => {});
  for (const kind of ['terms', 'base']) erdCall('/api/erdRemove', { ws: state.ws, kind }).catch(() => {});
  erd = null;
};
// 파일을 빗나가게 놓아도 브라우저가 그 파일을 열지 않게
$('erdmodal').ondragover = (e) => e.preventDefault();
$('erdmodal').ondrop = (e) => e.preventDefault();
$('erdprev').onclick = () => {
  if (erd.busy) return void erdCall('/api/rewriteCancel', { rid: erd.rid }).catch(() => {});
  erd.step -= 1;
  erdSay('');
  erdRender();
  if (erd.step === 0) erdStatus(erd);
};
$('erdnext').onclick = () => {
  if (erd.step === 1) return void erdDraft();
  if (erd.step === 2) {
    if (erdDrops() && !erd.dropOk) { erd.dropOk = true; return erdRender(); } // 삭제는 한 번 더 확인
    return void erdGenerate();
  }
  erd.step = 1; // 파일 다음, 또는 새로 만들기
  if (erd.result) { erd.result = null; erd.draft = null; erd.text = ''; }
  erdSay('');
  erdRender();
};
