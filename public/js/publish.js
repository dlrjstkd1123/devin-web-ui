// 퍼블리싱 자동화 모달: Figma 에서 고른 화면 ↔ 퍼블리싱한 결과 화면을 나란히 비교
const pubStates = new Map(); // 프로젝트(워크스페이스)마다 쓰던 내용을 남겨 둔다
let pub = null;
let pubTimer = null; // 걸린 시간 표시용
const PUB_ROUTE = '/mid/'; // 입력칸에 미리 적어 두는 경로 앞부분
const pubRoute = (state) => { const r = String(state.route || '').trim(); return !r || r === PUB_ROUTE ? '' : '/' + r.replace(/^\/+/, ''); };

const pubSay = (text, bad) => { $('pubmsg').textContent = text || ''; $('pubmsg').classList.toggle('bad', Boolean(bad)); };

const pubRunData = (started = Date.now()) => ({ items: [], tools: new Map(), files: new Map(), asks: new Map(), unreviewed: new Set(), reviewed: new Map(), busy: true, known: false, loaded: false, stop: '', started, ended: 0, error: '' });
// 새로고침해도 진행 중인 퍼블리싱에 다시 붙을 수 있게 이 PC 의 브라우저에 적어 둔다
const pubKey = (state) => 'pubrun:' + state.ws;
const pubRemember = (state) => { try { localStorage.setItem(pubKey(state), JSON.stringify({ sid: state.sid, route: state.route, started: state.run.started, figma: state.figma && { id: state.figma.id, name: state.figma.name, size: state.figma.size } })); } catch { /* 저장 공간이 없으면 새로고침 때만 못 잇는다 */ } };
const pubForget = (state) => { try { localStorage.removeItem(pubKey(state)); } catch { /* 무시 */ } };

function openPublish() {
  stopDrop($('pubmodal')); // 떨어지는 중에 다시 연 경우
  const ws = workspace || '';
  if (!pubStates.has(ws)) pubStates.set(ws, { ws, version: '3', url: 'http://localhost:8080', route: localStorage.getItem('pubroute:' + ws) || PUB_ROUTE, text: '', figma: null, result: null, sid: '', running: false, info: null, tab: 'log', run: null, marks: pubLoadMarks(ws), sent: pubLoadSent(ws), note: pubLoadNote(ws), noteBox: null, pending: null, editing: null, node: '', model: '', models: null });
  pub = pubStates.get(ws);
  $('pubproject').textContent = ws.split(/[\\/]/).at(-1).replace(/\.code-workspace$/i, '');
  pubSay('');
  $('pubmodal').showModal();
  pubResume(pub);
  pubRender();
  pubRestore(pub);
  pubLast(pub);
  pubModels(pub);
  pubRefresh();
  if (pub.sid && pub.running) pubConnect(pub);
  clearInterval(pubTimer);
  let ticks = 0;
  pubTimer = setInterval(() => {
    if (pub?.running) pubPaintHead(pub);
    if (++ticks % 4 === 0) pubHealth(pub);
  }, 1000);
}

function pubResume(state) {
  if (state.sid) return;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(pubKey(state))); } catch { return; }
  if (!saved?.sid) return;
  Object.assign(state, { sid: saved.sid, route: saved.route || state.route, running: true, resumed: true, run: pubRunData(saved.started) });
  if (saved.figma) pubLoadImage(state, 'figma').then((url) => { pubSetImage(state, 'figma', { ...saved.figma, url }); if (pub === state) pubRenderMain(); }).catch(() => {});
}

// 마지막으로 비교한 두 그림은 이 PC 에 남아 있으므로 새로고침해도 다시 보여 준다
async function pubRestore(state) {
  let found = false;
  for (const name of ['figma', 'result']) {
    if (state[name]) continue;
    const url = await pubLoadImage(state, name).catch(() => '');
    if (!url || state[name]) continue;
    pubSetImage(state, name, { url, restored: true, name: name === 'result' ? pubRoute(state) : '' });
    found = true;
  }
  if (!found) return;
  if (state.result && !state.running) state.tab = 'result';
  if (pub === state && $('pubmodal').open) pubRender();
}

// 마지막 퍼블리싱 대화를 서버가 기억한다. 새로고침이나 재시작 뒤에도 그 대화에 이어서 요청한다
async function pubLast(state) {
  if (state.running) return;
  const last = await erdCall('/api/pubLast', { ws: state.ws }).catch(() => null);
  if (!last?.sid || state.running) return;
  state.sid ||= last.sid;
  state.node ||= last.node || '';
  if (last.route && (!state.route || state.route === PUB_ROUTE)) state.route = last.route;
  if (pub === state && $('pubmodal').open) pubRender();
  pubSyncReview(state);
}

// 지금 고른 모델. 고른 적이 없으면 평소 쓰는 모델, 그것이 그림을 못 읽으면 목록의 것
const pubModel = (state) => {
  const list = state.models?.list || [];
  return [state.model, state.models?.current, 'swe-2-high'].find((v) => list.some((m) => m.value === v)) || list[0]?.value || '';
};
async function pubModels(state) {
  if (state.models) return;
  const got = await erdCall('/api/pubModels', {}).catch(() => null);
  if (!got?.list?.length) return;
  state.models = got;
  if (pub === state && $('pubmodal').open) pubRenderSide();
}

// 새 요청을 보내기 직전: 진행 화면을 비우고 진행 탭으로
function pubBegin(state) {
  state.stream?.close();
  Object.assign(state, { running: true, stopped: false, pending: null, editing: null, run: pubRunData(), tab: 'log' });
  if (state.ui) { Object.assign(state.ui, { rows: [], follow: true, shown: null }); state.ui.cards.clear(); }
  pubRender();
}

function pubClosed() {
  clearInterval(pubTimer);
  pub?.stream?.close(); // 다시 열면 처음부터 다시 받아 그대로 이어진다
  if (pub) pub.stream = null;
}
function closePublish() {
  pubClosed();
  dropClose($('pubmodal'));
}

async function pubRefresh() {
  const state = pub;
  try {
    state.info = await erdCall('/api/pubStatus', { ws: state.ws });
    if (!state.configLoaded) {
      Object.assign(state, { version: state.info.config.version, url: state.info.config.url, model: state.info.config.model || '', configLoaded: true });
    }
  } catch (error) {
    state.info = { error: error.message };
  }
  if (pub === state) pubRender();
}

// 이미지는 헤더가 필요해서 fetch 로 받아 임시 주소로 보여 준다
async function pubLoadImage(state, name) {
  const res = await fetch(`/pubimg?ws=${encodeURIComponent(state.ws)}&name=${name}&t=${Date.now()}`, { headers: { 'x-devin-ui': '1' } });
  if (!res.ok) throw new Error('이미지를 불러오지 못했습니다.');
  return URL.createObjectURL(await res.blob());
}
// 이전 주소는 바꿔 끼울 때만 버린다. 읽는 쪽에서 버리면, 동시에 읽다가 지금 쓰는 그림이 사라진다
function pubSetImage(state, name, image) {
  if (state[name]?.url) URL.revokeObjectURL(state[name].url);
  state[name] = image;
}

const pubDot = (ok, text, tip) => {
  const row = el('div', 'pubstat');
  const dot = el('i', 'erdsdot ' + (ok ? 'ok' : 'bad'));
  row.append(dot, el('span', '', text));
  if (tip) row.title = tip;
  return row;
};

function pubFillStatus(box, state) {
  const info = state.info;
  const rows = [el('b', '', '연결 확인')];
  const buttons = el('div', 'pubrow');
  if (!info) rows.push(el('small', '', '확인하는 중…'));
  else if (info.error) rows.push(el('small', 'bad', info.error));
  else {
    const name = info.figma.configured;
    // 잘 되어 있으면 초록 점과 이름만. 문제가 있거나 바뀌는 중일 때만 말을 붙인다
    const link = state.devin === 'failed' ? ['Devin ↔ Figma 연결 끊김', false] : state.devin === 'connecting' ? ['Devin ↔ Figma 연결하는 중…', false] : ['Devin ↔ Figma', true];
    rows.push(
      pubDot(info.figma.running, info.figma.running ? 'Figma 앱' : 'Figma 앱 연결 안 됨', 'Figma 데스크톱 앱 > Dev Mode 에서 MCP 서버를 켜야 합니다'),
      pubDot(Boolean(name) && link[1], name ? link[0] : 'Devin 에 Figma MCP 가 등록되어 있지 않음', 'AI 가 Figma 를 직접 읽는 연결입니다'),
      pubDot(info.skills.main, info.skills.main ? 'figma-vue-publishing 스킬' : 'figma-vue-publishing 스킬 없음 (플러그인 업데이트 필요)'),
    );
    for (const note of [info.skills.error, info.figma.error]) if (note) rows.push(el('small', 'bad', note));
    if (!info.figma.running) rows.push(el('small', 'bad', 'Figma 앱을 열고 Dev Mode 에서 "Enable desktop MCP server" 를 켜 주세요.'));
    if (state.devin === 'failed') {
      rows.push(el('small', 'bad', 'AI 가 Figma 를 읽지 못하고 있습니다. 다시 연결한 뒤 "이어서 하기" 를 눌러 주세요.'));
      buttons.append(erdButton('다시 연결', () => pubReconnect(state), 'primary pubmini'));
    }
  }
  buttons.append(erdButton('다시 확인', pubRefresh, 'pubmini'));
  box.replaceChildren(...rows, buttons);
}

function pubPaintStatus(state) {
  const box = $('pubbody').querySelector('.pubcheck');
  if (box && pub === state) pubFillStatus(box, state);
}

// 연결 표시는 열려 있는 동안 계속 확인한다
async function pubHealth(state) {
  if (!state?.info || state.info.error || !$('pubmodal').open) return;
  let now;
  try { now = await erdCall('/api/pubPing', { name: state.info.figma.configured || '' }); } catch { return; }
  if (now.figma === state.info.figma.running && now.devin === state.devin) return;
  state.info.figma.running = now.figma;
  state.devin = now.devin;
  pubPaintStatus(state);
}

// 진행 중이면 먼저 멈추고 Devin 을 다시 켠다. 대화 내용은 남는다
async function pubReconnect(state) {
  try {
    if (state.running && state.sid) await erdCall('/api/cancel', { sid: state.sid });
    await erdCall('/api/pubReconnect', {});
    state.devin = 'connecting';
    pubPaintStatus(state);
    pubSay('Devin 을 다시 연결하는 중입니다. 초록 점이 되면 "이어서 하기" 를 눌러 주세요.');
  } catch (error) { pubSay(error.message, true); }
}

// 끊기거나 중지된 작업을 같은 대화에서 이어 간다 (지금까지 분석한 내용을 그대로 쓴다)
async function pubContinue(state) {
  pubBegin(state);
  pubSay('이어서 하도록 요청했습니다.');
  try {
    await erdCall('/api/pubContinue', { ws: state.ws, sid: state.sid, model: pubModel(state) });
    pubRemember(state);
    pubConnect(state);
  } catch (error) {
    Object.assign(state, { running: false, stopped: true });
    pubSay(error.message, true);
    pubRender();
  }
}

function pubRender() {
  pubRenderSide();
  pubRenderMain();
}

function pubRenderSide() {
  const state = pub;
  const typing = state.noteBox && document.activeElement === state.noteBox; // 다시 그려도 적던 곳에 커서가 남게
  const side = el('div', 'pubside');
  const info = state.info;

  // 연결 상태
  const status = el('div', 'pubbox pubcheck');
  pubFillStatus(status, state);
  side.append(status);

  // Vue 버전: 고르면 그 버전의 화면 연계 스킬을 함께 쓴다
  const ver = el('div', 'pubbox');
  ver.append(el('b', '', 'Vue 버전'));
  // 다시 그리지 않고 같은 자리에서 움직여야 부드럽게 넘어간다
  const seg = el('div', 'pubseg');
  seg.dataset.v = state.version;
  seg.append(el('i', 'pubthumb'));
  for (const v of ['2', '3']) {
    const b = el('button', state.version === v ? 'on' : '', `Vue ${v}`);
    b.type = 'button';
    b.onclick = () => {
      if (state.running || state.version === v) return;
      state.version = v;
      seg.dataset.v = v;
      seg.querySelector('.on')?.classList.remove('on');
      b.classList.add('on');
      pubSaveConfig(state);
      pubRenderMates(state);
    };
    seg.append(b);
  }
  ver.append(seg);
  const matesBox = el('div', 'pubmates');
  ver.append(matesBox);
  side.append(ver);
  pubFillMates(matesBox, state);

  // 모델: 여기서 고른 것으로 처음 요청·수정 요청·이어서 하기를 모두 보낸다
  const ai = el('div', 'pubbox');
  ai.append(el('b', '', '모델'));
  if (!state.models) ai.append(el('small', '', '모델 목록을 읽는 중…'));
  else {
    const free = (m) => (isFree(prices[m.value]) ? 1 : 0); // 무료를 위로
    const select = erdSelect([...state.models.list].sort((a, b) => free(b) - free(a)).map((m) => [m.value, m.name + (free(m) ? ' · 무료' : '')]), pubModel(state), (v) => { state.model = v; pubSaveConfig(state); });
    select.querySelector('.fhead').disabled = state.running;
    ai.append(select, el('small', '', '화면 그림을 읽을 수 있는 모델만 보입니다.'));
  }
  side.append(ai);

  // 개발 서버
  const dev = el('div', 'pubbox');
  dev.append(el('b', '', '결과 화면 확인 주소'));
  const field = (label, key, placeholder) => {
    const wrap = el('label', 'pubfield');
    const input = el('input');
    input.value = state[key] || '';
    input.placeholder = placeholder;
    input.disabled = state.running;
    input.oninput = () => { state[key] = input.value; };
    input.onchange = () => { if (key === 'route') localStorage.setItem('pubroute:' + state.ws, input.value); pubSaveConfig(state); };
    wrap.append(el('span', '', label), input);
    return wrap;
  };
  dev.append(field('주소', 'url', 'http://localhost:8080'));
  dev.append(field('경로', 'route', '예: /mid/0130000000'));
  dev.append(el('small', '', '개발 서버는 미리 켜 두세요. 이 PC(localhost)만 쓸 수 있습니다.'));
  side.append(dev);

  // 설명
  const desc = el('div', 'pubbox');
  desc.append(el('b', '', '처음 퍼블리싱 설명'));
  const text = el('textarea');
  text.rows = 12;
  text.placeholder = '이 화면에 대해 알려 줄 내용을 적어 주세요. 예) 목록 화면이고 검색 조건은 상단에 있어요. 기존 공통 컴포넌트를 최대한 써 주세요.';
  text.value = state.text;
  text.disabled = state.running;
  text.oninput = () => { state.text = text.value; };
  desc.append(text);
  side.append(desc);

  const actions = el('div', 'pubactions');
  const resumable = state.stopped && state.sid && !state.running;
  if (resumable) actions.append(erdButton('이어서 하기', () => pubContinue(state), 'primary'));
  actions.append(
    erdButton(state.figma ? 'Figma 화면 다시 가져오기' : 'Figma 화면 가져오기', () => pubGetFigma(state), ''),
    erdButton(state.running ? '퍼블리싱 중…' : resumable ? '처음부터 다시 시작' : '퍼블리싱 시작', () => pubStart(state), resumable ? '' : 'primary'),
  );
  actions.querySelectorAll('button').forEach((b) => { b.disabled = state.running; });
  side.append(actions);

  const old = $('pubbody').querySelector('.pubside');
  const scrolled = old?.scrollTop || 0;
  if (old) old.replaceWith(side);
  else $('pubbody').prepend(side);
  side.scrollTop = scrolled;
  pubMarksList(state);
  if (typing && state.noteBox.isConnected) state.noteBox.focus({ preventScroll: true });
}

function pubRenderMain() {
  const state = pub;
  const main = $('pubbody').querySelector('.pubmain') || $('pubbody').appendChild(el('div', 'pubmain'));
  const panes = main.querySelector('.pubpanes') || main.appendChild(el('div', 'pubpanes'));
  state.ui ||= pubRightPane(state);
  // 그림이 그대로면 왼쪽 칸을 갈아끼우지 않는다. 그래야 다시 그려도 보던 위치가 남는다
  const sign = `${state.figma?.url || ''}|${state.figma?.name || ''}`;
  if (panes.children[1] !== state.ui.root || panes.children[0].dataset.sign !== sign) {
    const figma = pubPane('Figma', state.figma, 'Figma 에서 레이어를 고른 뒤 "화면 가져오기" 를 눌러 주세요.');
    figma.dataset.sign = sign;
    if (panes.children[1] === state.ui.root) panes.children[0].replaceWith(figma);
    else panes.replaceChildren(figma, state.ui.root);
  }
  pubPaint(state);
}

function pubFillMates(box, state) {
  const mates = state.info?.skills?.[`vue${state.version}`] || [];
  const note = el('small', '', mates.length ? '화면 연계에 함께 쓰는 스킬' : `vue${state.version}-* 스킬이 설치되어 있지 않습니다`);
  const chips = el('div', 'pubchips');
  for (const n of mates) chips.append(el('span', 'pubchip', n));
  box.replaceChildren(note, chips);
}
const pubRenderMates = (state) => { const box = $('pubbody').querySelector('.pubmates'); if (box) pubFillMates(box, state); };

function pubPane(title, image, empty) {
  const pane = el('section', 'pubpane');
  const head = el('div', 'pubpanehead');
  head.append(el('b', '', title));
  if (image?.name) head.append(el('span', 'pubname', image.name));
  if (image?.size) head.append(el('span', 'pubname', `${image.size.w} × ${image.size.h}`));
  const view = el('div', 'pubview');
  if (image?.url) {
    const img = el('img');
    img.src = image.url;
    img.alt = title;
    img.draggable = false;
    view.append(pubCanvas(img, 'left'));
  } else view.append(el('div', 'pubempty', empty));
  pane.append(head, view);
  return pane;
}

// ───────────── 오른쪽 칸: 진행 · 코드 · 결과 화면 ─────────────
function pubRightPane(state) {
  const root = el('section', 'pubpane');
  const head = el('div', 'pubpanehead');
  const tabs = el('div', 'pubtabs');
  const btn = {};
  for (const [key, name] of [['log', '진행'], ['code', '코드'], ['result', '결과 화면'], ['sent', '보낸 요청']]) {
    btn[key] = erdButton(name, () => { state.tab = key; pubPaint(state); if (key === 'code') pubSyncReview(state); }, '');
    tabs.append(btn[key]);
  }
  const now = el('span', 'pubname pubnow');
  const chat = erdButton('대화로 보기', () => {
    const talk = listed.find((t) => t.sid === state.sid);
    if (!talk) return pubSay('대화 목록에서 찾지 못했습니다. 왼쪽 목록에서 열어 주세요.', true);
    closePublish();
    openSession(talk);
  }, 'pubmini pubchat');
  const reshot = erdButton('다시 캡처', async () => {
    reshot.disabled = true;
    await pubCaptureResult(state);
    reshot.disabled = false;
  }, 'pubmini pubchat');
  head.append(tabs, now, reshot, chat);
  const asks = el('div', 'pubasks');
  const log = el('div', 'pubview pubtab publog');
  const code = el('div', 'pubview pubtab pubcode');
  const result = el('div', 'pubview pubtab');
  const sent = el('div', 'pubview pubtab pubsent');
  const review = el('div', 'pubreview');
  review.hidden = true;
  root.append(head, asks, log, code, result, sent, review);
  const ui = { root, btn, now, chat, reshot, asks, log, code, result, sent, review, rows: [], cards: new Map(), follow: true, shown: '' };
  // 맨 아래를 보고 있을 때만 따라 내려간다. 위로 올려 읽는 중이면 그대로 둔다
  log.onscroll = () => { ui.follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40; };
  return ui;
}

// 도구 이름을 알아보기 쉬운 말로
function pubLabel(d) {
  const meta = d._meta || {};
  const input = d.rawInput || {};
  const title = String(d.title || d.kind || '도구').replace(/`/g, '');
  const name = String(meta['cognition.ai/toolName'] || meta['cognition.ai/inferenceToolName'] || '');
  const all = `${title} ${name}`;
  const file = String(input.file_path || input.path || d.locations?.[0]?.path || '').split(/[\\/]/).slice(-2).join('/');
  if (/get_design_context/.test(all)) return ['Figma 디자인 읽기', ''];
  if (/get_screenshot/.test(all)) return ['Figma 화면 확인', ''];
  if (/get_variable_defs/.test(all)) return ['Figma 색·글꼴 값 읽기', ''];
  if (/get_metadata/.test(all)) return ['Figma 레이어 구조 읽기', ''];
  if (input.skill) return ['스킬 불러오기', String(input.skill)];
  if (d.kind === 'edit' || (d.content || []).some((c) => c.type === 'diff')) return ['코드 작성', file];
  if (input.command) return ['명령 실행', String(input.command)];
  if (d.kind === 'search') return ['검색', String(input.query || input.pattern || title)];
  if (d.kind === 'read') return ['파일 읽기', file];
  return [title, file];
}

const pubElapsed = (run) => { const s = Math.max(0, Math.round(((run.ended || Date.now()) - run.started) / 1000)); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`; };

function pubPaintHead(state) {
  const ui = state.ui, run = state.run;
  if (!ui) return;
  ui.btn.code.textContent = run?.files.size ? `코드 ${run.files.size}` : '코드';
  const asked = state.sent.reduce((sum, round) => sum + round.items.length, 0);
  ui.btn.sent.textContent = asked ? `보낸 요청 ${asked}` : '보낸 요청';
  for (const [key, b] of Object.entries(ui.btn)) b.classList.toggle('on', state.tab === key);
  ui.chat.hidden = !state.sid;
  ui.reshot.hidden = state.tab !== 'result' || state.running;
  if (state.tab === 'result' && state.result) ui.now.textContent = [state.result.name, state.result.size && `${state.result.size.w} × ${state.result.size.h}`].filter(Boolean).join(' · ');
  else if (!run) ui.now.textContent = '';
  else if (!state.running) ui.now.textContent = `끝남 · ${pubElapsed(run)}`;
  else {
    const active = [...run.tools.values()].filter((d) => d.status !== 'completed' && d.status !== 'failed').at(-1);
    const [what, target] = active ? pubLabel(active) : ['AI 가 생각하는 중', ''];
    ui.now.textContent = run.asks.size ? '허용을 기다리는 중' : `지금: ${what}${target ? ' · ' + target : ''} · ${pubElapsed(run)}`;
  }
}

function pubPaintLog(state) {
  const ui = state.ui, run = state.run;
  if (!run?.items.length) {
    ui.rows = [];
    ui.log.replaceChildren(el('div', 'pubempty', state.running ? 'AI 에게 요청했습니다. 곧 진행 상황이 나옵니다.' : '퍼블리싱을 시작하면 여기에 진행 상황이 나옵니다.'));
    return;
  }
  if (!ui.rows.length) ui.log.replaceChildren();
  run.items.forEach((item, i) => {
    let row = ui.rows[i];
    if (item.type === 'text') {
      if (!row) { row = el('p', 'pubsaid'); ui.log.append(row); ui.rows[i] = row; }
      if (row.textContent !== item.text) row.textContent = item.text;
      return;
    }
    const d = run.tools.get(item.id);
    const [what, target] = pubLabel(d);
    const status = d.status === 'completed' ? 'ok' : d.status === 'failed' ? 'bad' : state.running ? 'run' : '';
    const sign = `${what}\n${target}\n${status}`;
    if (!row) { row = el('div', 'pubstep'); ui.log.append(row); ui.rows[i] = row; }
    if (row.dataset.sign === sign) return;
    row.dataset.sign = sign;
    const text = el('span', 'pubwhat');
    text.append(el('b', '', what), el('small', '', target));
    row.title = target;
    row.replaceChildren(el('i', 'erdsdot ' + status), text);
  });
  if (ui.follow) ui.log.scrollTop = ui.log.scrollHeight;
}

function pubPaintCode(state) {
  const ui = state.ui, run = state.run;
  if (!run?.files.size) {
    ui.cards.clear();
    ui.code.replaceChildren(el('div', 'pubempty', '아직 작성한 코드가 없습니다. 파일을 고치면 바로 여기에 나옵니다.'));
    return;
  }
  if (!ui.cards.size) ui.code.replaceChildren();
  for (const [file, f] of run.files) {
    let card = ui.cards.get(file);
    if (card && card.file === f) { pubPaintActs(state, card, file); continue; } // 바뀌지 않은 파일은 건드리지 않아야 읽던 위치가 남는다
    const parts = file.split(/[\\/]/);
    const lines = f.tooBig ? [] : diffLines(f.before, f.after);
    const { add, del } = stats(lines);
    const node = el('details', 'diff');
    node.open = card ? card.node.open : true;
    const summary = el('summary');
    summary.append(fileIcon(parts.at(-1)), `${parts.at(-1)} `, el('span', 'add', `+${add} `), el('span', 'del', `−${del}`), el('small', '', [f.pending ? '작성 중' : f.before == null && !f.tooBig ? '새 파일' : '', parts.slice(-4, -1).join('/')].filter(Boolean).join(' · ')));
    summary.title = file;
    const acts = el('span', 'pubacts');
    summary.append(acts);
    const body = f.tooBig ? el('pre', '', '파일이 너무 커서 비교를 생략했습니다') : diffBody(parts.at(-1), f.before, f.after);
    node.append(summary, body);
    const scrolled = card?.body.scrollTop || 0;
    if (card) card.node.replaceWith(node);
    else ui.code.append(node);
    body.scrollTop = scrolled;
    ui.cards.set(file, { node, body, acts, file: f });
    pubPaintActs(state, ui.cards.get(file), file);
  }
}

function pubPaintAsks(state) {
  const ui = state.ui;
  const asks = [...(state.run?.asks || [])];
  const sign = asks.map(([id]) => id).join();
  if (ui.shown === sign) return;
  ui.shown = sign;
  ui.asks.replaceChildren(...asks.map(([requestId, ask]) => {
    const row = el('div', 'pubask');
    row.append(el('span', '', `허용이 필요합니다: ${ask.title}`));
    for (const option of ask.options) {
      row.append(erdButton(option.name || option.optionId, () => erdCall('/api/permission', { sid: state.sid, requestId, optionId: option.optionId }).catch((e) => pubSay(e.message, true)), /allow|허용|yes/i.test(option.optionId + option.name) ? 'primary' : ''));
    }
    return row;
  }));
}

function pubPaint(state) {
  const ui = state.ui;
  if (!ui) return;
  pubPaintHead(state);
  pubPaintAsks(state);
  pubPaintReview(state);
  ui.log.hidden = state.tab !== 'log';
  ui.code.hidden = state.tab !== 'code';
  ui.result.hidden = state.tab !== 'result';
  ui.sent.hidden = state.tab !== 'sent';
  queueMicrotask(() => pubMarksPaint(state)); // 아래에서 그림을 바꾼 뒤에 표시를 올린다
  if (state.tab === 'log') pubPaintLog(state);
  else if (state.tab === 'code') pubPaintCode(state);
  else if (state.tab === 'sent') pubPaintSent(state);
  else if (ui.result.dataset.url !== (state.result?.url || '')) {
    ui.result.dataset.url = state.result?.url || '';
    const img = state.result?.url && el('img');
    if (img) Object.assign(img, { src: state.result.url, alt: '퍼블리싱 결과', draggable: false });
    ui.result.replaceChildren(img ? pubCanvas(img, 'right') : el('div', 'pubempty', '퍼블리싱이 끝나면 여기에 결과 화면이 나옵니다.'));
  } else if (!ui.result.childElementCount) ui.result.replaceChildren(el('div', 'pubempty', '퍼블리싱이 끝나면 여기에 결과 화면이 나옵니다.'));
}

// 알림이 몰려와도 화면은 한 번씩만 다시 그린다
function pubSchedule(state) {
  if (state.painting) return;
  state.painting = setTimeout(() => { state.painting = 0; if (pub === state && $('pubmodal').open) pubPaint(state); }, 120);
}

// ───────────── 진행 중인 대화의 알림 받기 (채팅 화면이 받는 것과 같은 알림) ─────────────
function pubConnect(state) {
  state.stream?.close();
  const stream = new EventSource('/events?sid=' + encodeURIComponent(state.sid));
  state.stream = stream;
  stream.onmessage = (m) => { if (state.stream === stream) pubEvent(state, JSON.parse(m.data)); };
}

function pubEvent(state, e) {
  const run = state.run;
  if (e.type === 'reset') {
    Object.assign(run, { items: [], tools: new Map(), files: new Map(), asks: new Map(), unreviewed: new Set(), reviewed: new Map(), known: false, loaded: false, stop: '', error: '' });
    if (state.ui) { state.ui.rows = []; state.ui.cards.clear(); state.ui.shown = null; }
  } else if (e.type === 'update') pubUpdate(run, e.update);
  else if (e.type === 'user') Object.assign(run, { stop: '', error: '' }); // 다음 요청이 시작되면 앞 요청의 끝은 잊는다
  else if (e.type === 'mcp') {
    if (e.name === state.info?.figma?.configured) { state.devin = e.status; pubPaintStatus(state); }
  }
  else if (e.type === 'permission') run.asks.set(e.requestId, { title: e.toolCall?.title || '권한 요청', options: e.options || [] });
  else if (e.type === 'permission_done') run.asks.delete(e.requestId);
  else if (e.type === 'changes') { for (const c of e.list) run.files.set(c.file, { before: c.before, after: c.after, tooBig: c.tooBig, pending: false }); run.unreviewed = new Set(e.list.map((c) => c.file)); }
  else if (e.type === 'reviewed') { for (const file of e.files) run.reviewed.set(file, e.accept); }
  else if (e.type === 'error') run.error = e.text;
  else if (e.type === 'state') { run.busy = e.busy; run.known = true; }
  else if (e.type === 'turn_end') {
    run.stop = e.stopReason || 'end_turn';
    if (run.loaded) return pubFinish(state, run.stop); // 지난 기록을 받는 중에는 끝까지 받고 판단한다
  } else if (e.type === 'loaded') {
    run.loaded = true;
    if (!run.known) return pubFinish(state, 'lost'); // 서버를 다시 켜서 대화가 사라진 경우
    if (!run.busy) return pubFinish(state, run.stop);
  }
  pubSchedule(state);
}

function pubUpdate(run, u) {
  if (u.sessionUpdate === 'agent_message_chunk') {
    const last = run.items.at(-1);
    if (last?.type === 'text') last.text += u.content?.text || '';
    else run.items.push({ type: 'text', text: u.content?.text || '' });
    return;
  }
  if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return;
  let d = run.tools.get(u.toolCallId);
  if (!d) { d = {}; run.tools.set(u.toolCallId, d); run.items.push({ type: 'tool', id: u.toolCallId }); }
  for (const [key, value] of Object.entries(u)) if (value != null) d[key] = value;
  for (const c of d.content || []) {
    if (c.type !== 'diff' || d.status === 'failed') continue;
    const prev = run.files.get(c.path);
    const next = { before: prev ? prev.before : c.oldText ?? null, after: c.newText, pending: d.status !== 'completed' };
    if (!prev || prev.after !== next.after || prev.pending !== next.pending) run.files.set(c.path, next);
  }
}

function pubFinish(state, reason) {
  if (!state.running) return pubSchedule(state);
  state.running = false;
  Object.assign(state.run, { busy: false, ended: Date.now() });
  state.run.asks.clear();
  // 끝난 뒤에는 더 받지 않는다. 그래야 서버를 다시 켜도 화면의 진행·코드 내용이 남는다
  const stream = state.stream;
  setTimeout(() => stream?.close(), 1500);
  if (reason === 'lost' && state.resumed) { // 새로고침 뒤 서버까지 다시 켠 경우: 지난 진행 내용은 없지만 오류는 아니다
    state.resumed = false;
    pubForget(state);
    if (pub === state && $('pubmodal').open) pubRender();
    return;
  }
  let why = '';
  if (reason === 'lost') why = '진행하던 대화를 찾을 수 없습니다. 서버가 다시 켜진 경우입니다. 다시 시작해 주세요.';
  else if (reason === 'cancelled') why = '중지되었습니다.';
  else if (state.run.error) why = state.run.error;
  else if (!state.run.files.size) why = '코드를 고치지 않고 끝났습니다. 진행 탭의 마지막 내용을 확인해 주세요.';
  state.stopped = Boolean(why) && reason !== 'lost';
  if (reason === 'lost') pubForget(state); // 그 밖에는 남겨 둔다. 새로고침해도 진행·코드·결과를 다시 불러온다
  if (why) pubSay(why, true);
  else pubCaptureResult(state);
  if (pub === state && $('pubmodal').open) pubRender();
}

async function pubSaveConfig(state) {
  try {
    await erdCall('/api/pubConfig', { ws: state.ws, version: state.version, url: state.url, model: state.model });
    pubSay('');
  } catch (error) { pubSay(error.message, true); }
}

async function pubGetFigma(state) {
  pubSay('Figma 에서 선택한 화면을 가져오는 중…');
  try {
    const node = await erdCall('/api/pubFigma', { ws: state.ws });
    pubSetImage(state, 'figma', { ...node, url: await pubLoadImage(state, 'figma') });
    state.result = null;
    pubSay(`가져왔습니다: ${node.name || node.id || '선택한 레이어'}`);
  } catch (error) { pubSay(error.message, true); }
  if (pub === state) pubRender();
}

async function pubStart(state) {
  if (!state.figma?.id) return pubSay('먼저 Figma 화면을 가져와 주세요.', true); // 되살린 그림만으로는 어느 레이어인지 모른다
  if (!state.info?.skills?.main) return pubSay('figma-vue-publishing 스킬이 없습니다. 플러그인을 업데이트해 주세요.', true);
  await pubSaveConfig(state);
  Object.assign(state, { sid: '', result: null, marks: [], note: '', noteBox: null });
  pubSaveMarks(state);
  pubSaveNote(state);
  pubBegin(state);
  pubSay('AI 에게 퍼블리싱을 요청했습니다.');
  try {
    const { sid } = await erdCall('/api/pubRun', { ws: state.ws, model: pubModel(state), version: state.version, node: state.figma && { id: state.figma.id, name: state.figma.name }, description: state.text, route: pubRoute(state) });
    state.sid = sid;
    pubRemember(state);
    pubConnect(state);
  } catch (error) {
    state.running = false;
    pubSay(error.message, true);
    pubRender();
  }
}

// 개발 서버를 켜고(꺼져 있으면) 결과 화면을 캡처한다
async function pubCaptureResult(state, stay) {
  try {
    pubSay('개발 서버를 확인하는 중…');
    await erdCall('/api/pubDevCheck', { ws: state.ws });
    pubSay('결과 화면을 캡처하는 중…');
    const shot = await erdCall('/api/pubShot', { ws: state.ws, route: pubRoute(state), node: state.figma?.id });
    pubSetImage(state, 'result', { size: shot.size, url: await pubLoadImage(state, 'result'), name: pubRoute(state) || '/' });
    if (!stay) state.tab = 'result';
    pubSay('끝났습니다. 왼쪽 Figma 와 오른쪽 결과를 비교해 보세요.');
  } catch (error) { pubSay(error.message, true); }
  if (pub === state) pubRender();
}

$('pubclose').onclick = closePublish;
// Esc: 적는 중이면 그것만 취소하고, 아니면 닫기 버튼과 똑같이 닫는다
$('pubmodal').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  if (!pubEscape()) closePublish();
});
$('pubmodal').addEventListener('cancel', (e) => { e.preventDefault(); if (!pubEscape()) closePublish(); });
$('pubmodal').addEventListener('close', pubClosed);
registerTool({ name: '퍼블리싱', hint: 'Figma 화면을 Vue 코드로 만들고 비교', open: openPublish });
