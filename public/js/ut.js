// 단위테스트 자동화: 대상 → 테스트 항목 문서(검토·수정·내려받기)
let ut = null;
const utSteps = ['대상', '항목 검토'];

const utSay = (text, bad) => { $('utmsg').textContent = text || ''; $('utmsg').classList.toggle('bad', Boolean(bad)); };

function openUt() {
  ut = ut || { step: 0, target: '', note: '', url: '', model: '', items: null, sid: '', run: '', busy: 0 };
  utSay('');
  $('utmodal').showModal();
  utRender();
  if (!erdModelList) erdCall('/api/erdModels', {}).then((r) => { erdModelList = r.list; if (ut?.step === 0) utRender(); }).catch(() => {});
  if (ut.sid && !ut.items && !ut.busy) utWatch(ut);
}

function utRender() {
  const body = $('utbody');
  body.replaceChildren();
  $('utsteps').replaceChildren(...utSteps.map((name, i) => {
    const li = el('li', (i === ut.step ? 'on ' : '') + (i < ut.step ? 'can' : ''), name);
    li.onclick = () => { if (i < ut.step && !ut.busy) { ut.step = i; utRender(); } };
    return li;
  }));
  if (ut.step === 0) utTargetStep(body); else utItemsStep(body);
  utButtons();
}

// ① 대상
function utTargetStep(body) {
  const row = el('div', 'erdrow');
  const model = el('label', '', '항목을 만들 모델');
  const list = erdModelList || choices(option('model')).map((o) => ({ value: o.value, name: o.name }));
  model.append(erdSelect([['', '무료 모델 (자동)'], ...list.map((o) => [o.value, `${o.name}${isFree(prices[o.value]) ? ' · 무료' : ''}`])], ut.model, (v) => { ut.model = v; }));
  row.append(model);
  const field = (label, input) => { const l = el('label', 'utfield', label); l.append(input); return l; };
  const target = el('input');
  target.value = ut.target;
  target.placeholder = '예) 공지사항 목록 (화면 파일명이나 경로를 알면 함께 적어 주세요. 훨씬 빨라집니다)';
  target.oninput = () => { ut.target = target.value; utButtons(); };
  const url = el('input');
  url.value = ut.url;
  url.placeholder = '예) http://localhost:8080 (테스트를 돌릴 때 필요합니다. 비워도 됩니다)';
  url.oninput = () => { ut.url = url.value; };
  const note = el('textarea');
  note.value = ut.note;
  note.placeholder = '추가로 알려 줄 것이 있으면 적어 주세요.\n예) 관리자와 사용자 화면을 따로 나눠 줘. 첨부파일과 에디터 이미지 업로드도 포함해 줘.';
  note.oninput = () => { ut.note = note.value; };
  body.append(row, field('테스트할 메뉴·화면', target), field('테스트 사이트 주소', url), field('추가 설명', note),
    el('p', 'erdnote', '먼저 프로젝트 코드를 읽고 기능을 빠짐없이 뽑아 테스트 항목 표를 만듭니다. 브라우저 실행은 하지 않으며, 항목표만 내려받아도 됩니다.'));
}

// ② 항목 검토: 역할별 표를 고친다
function utItemsStep(body) {
  const roles = [...new Set(ut.items.map((i) => i.role))];
  // 같은 중메뉴끼리 붙여서 번호를 묶는다 (순서는 처음 나온 메뉴 기준)
  const menuOf = (i) => (i.screen.split('>')[0] || '').trim();
  ut.items = roles.flatMap((role) => {
    const list = ut.items.filter((i) => i.role === role);
    const order = [...new Set(list.map(menuOf))];
    return list.map((item, n) => ({ item, n })).sort((a, b) => order.indexOf(menuOf(a.item)) - order.indexOf(menuOf(b.item)) || a.n - b.n).map((x) => x.item);
  });
  roles.forEach((role) => {
    const rows = ut.items.filter((i) => i.role === role);
    const box = el('section', 'utrole');
    const head = el('div', 'utrolehead');
    head.append(el('b', '', role), el('span', '', `${rows.length}개`));
    box.append(head);
    const table = el('div', 'uttable');
    table.append(el('b', 'uth no', '번호'), el('b', 'uth no', '일련번호'), el('b', 'uth', '화면명'), el('b', 'uth', '점검사항'), el('b', 'uth', ''));
    // 같은 중메뉴(화면명에서 ' > ' 앞부분)는 같은 번호로 묶고, 일련번호는 번호-001 로 매긴다
    const menus = [], seen = {};
    rows.forEach((item, n) => {
      const menu = (item.screen.split('>')[0] || '').trim();
      if (!menus.includes(menu)) menus.push(menu);
      item.menu = menu; item.group = menus.indexOf(menu) + 1; seen[menu] = (seen[menu] || 0) + 1; item.serial = `${item.group}-${String(seen[menu]).padStart(3, '0')}`;
      item.first = seen[menu] === 1;
    });
    rows.forEach((item, n) => {
      const screen = el('input');
      screen.value = item.screen;
      screen.oninput = () => { item.screen = screen.value; };
      const check = el('textarea');
      check.value = item.check;
      check.rows = Math.max(1, Math.ceil(item.check.length / 60));
      check.oninput = () => { item.check = check.value; utButtons(); };
      if (item.first) {
        const no = el('span', 'utno first', String(item.group));
        no.style.gridRow = `span ${rows.filter((r) => r.menu === item.menu).length}`;
        table.append(no);
      }
      table.append(el('span', 'utno ser', item.serial), screen, check, erdButton('✕', () => { ut.items.splice(ut.items.indexOf(item), 1); utRender(); }, 'erddel'));
    });
    box.append(table, erdButton('＋ 항목 추가', () => { const last = rows.at(-1); ut.items.splice(ut.items.indexOf(last) + 1, 0, { role, no: '', screen: last?.screen || '', check: '' }); utRender(); }, 'hwpxadd'));
    body.append(box);
  });
  if (ut.done) body.append(utDone());
}

function utDone() {
  const box = el('div', 'hwpxdone');
  box.append(el('i', 'sd'), el('b', '', '바탕화면에 저장했습니다'), el('span', 'hwpxname', ut.done.files.map((f) => f.split(/[\\/]/).at(-1)).join(' · ')));
  const acts = el('div', 'hwpxacts');
  acts.append(erdButton('엑셀 열기', () => erdCall('/api/utOpen', { file: ut.done.files[0] }).catch((e) => utSay(e.message, true)), 'primary'),
    erdButton('폴더에서 보기', () => erdCall('/api/utReveal', { file: ut.done.files[0] }).catch((e) => utSay(e.message, true))));
  const wrap = el('div', 'utdone');
  wrap.append(box, acts);
  return wrap;
}

function utButtons() {
  const busy = Boolean(ut.busy), step = ut.step;
  $('utprev').hidden = step === 0;
  $('utprev').disabled = busy;
  $('utnext').hidden = step === 1 && false;
  $('utnext').textContent = busy ? '취소' : step === 0 ? '항목 만들기' : '항목표 내려받기';
  const ready = step === 0 ? ut.target.trim() : ut.items?.length && ut.items.every((i) => i.check.trim());
  $('utnext').disabled = !busy && !ready;
  $('utchat').hidden = !(ut.sid && step === 0 && busy);
}

// 대화가 끝나고 항목 파일이 생길 때까지 지켜본다
function utWatch(state) {
  state.busy = state.busy || Date.now();
  clearInterval(state.timer);
  state.timer = setInterval(async () => {
    if (ut !== state) return clearInterval(state.timer);
    const r = await erdCall('/api/utItems', { sid: state.sid, run: state.run }).catch(() => null);
    // 대화가 권한 승인을 기다리면 알려 준다 (승인은 대화 화면에서 직접 한다)
    utSay(r?.waiting ? '대화에서 승인을 기다리고 있습니다. [대화 보기]에서 확인해 주세요.' : `테스트 항목을 만드는 중… ${Math.round((Date.now() - state.busy) / 1000)}초${r?.calls ? ` · 코드 확인 ${r.calls}회${r.last ? ` · ${r.last}` : ''}` : ''}`, Boolean(r?.waiting));
    if (!r || r.busy) return;
    clearInterval(state.timer);
    state.busy = 0;
    if (r.items) { state.items = r.items; state.step = 1; utSay(''); } else utSay('항목 문서가 만들어지지 않았습니다. 대화에서 무슨 일이 있었는지 확인해 주세요.', true);
    if ($('utmodal').open) utRender();
  }, 2000);
  utSay('테스트 항목을 만드는 중…');
  utButtons();
}

async function utStart() {
  const state = ut;
  state.items = null;
  state.done = null;
  state.busy = Date.now();
  utSay('대화를 시작하는 중…');
  utButtons();
  try {
    const r = await erdCall('/api/utStart', { ws: workspace || '', target: state.target, note: state.note, url: state.url, model: state.model });
    state.sid = r.sid;
    state.run = r.run;
    utWatch(state);
  } catch (error) {
    state.busy = 0;
    utSay(error.message, true);
    utButtons();
  }
}

async function utExport() {
  ut.done = null;
  utSay('엑셀로 만드는 중…');
  try {
    ut.done = await erdCall('/api/utExport', { items: ut.items, name: ut.target });
    utSay('');
  } catch (error) { utSay(error.message, true); }
  utRender();
}

$('utclose').onclick = () => dropClose($('utmodal'));
$('utmodal').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dropClose($('utmodal')); } });
$('utprev').onclick = () => { ut.step = 0; ut.done = null; utSay(''); utRender(); };
$('utchat').onclick = () => {
  const talk = listed.find((t) => t.sid === ut.sid);
  if (!talk) return utSay('대화 목록에서 찾지 못했습니다. 왼쪽 목록에서 열어 주세요.', true);
  dropClose($('utmodal'));
  openSession(talk);
};
$('utnext').onclick = () => {
  if (ut.busy) { clearInterval(ut.timer); ut.busy = 0; utSay('멈췄습니다. 대화는 계속 진행 중일 수 있습니다.'); return utRender(); }
  if (ut.step === 0) utStart(); else utExport();
};

registerTool({ name: '단위테스트', hint: '메뉴별 테스트 항목을 뽑아 검토하고 엑셀로 받기', open: openUt });
