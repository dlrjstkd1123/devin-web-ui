// 퍼블리싱 2단계: 화면에 드래그해서 표시하고 수정 요청하기
// 왼쪽(Figma)은 파랑, 오른쪽(결과)은 항상 빨강. 왼쪽을 먼저 그리면 다음 오른쪽과 한 세트이고, 같은 번호를 단다.
// 위치는 그림 크기에 대한 비율(0~1)로 들고 있어서 창 크기가 바뀌어도 그대로 맞는다
const pubClamp = (v) => Math.min(1, Math.max(0, v));
const pubPoint = (canvas, e) => { const r = canvas.getBoundingClientRect(); return { x: pubClamp((e.clientX - r.left) / r.width), y: pubClamp((e.clientY - r.top) / r.height) }; };
const pubPlace = (node, b) => Object.assign(node.style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' });
const pubHot = (id, on) => { for (const n of $('pubbody').querySelectorAll(`[data-mark="${id}"]`)) n.classList.toggle('hot', on); };

const pubSaveMarks = (state) => { try { localStorage.setItem('pubmarks:' + state.ws, JSON.stringify(state.marks.filter((m) => m.text).map(({ draft, ...m }) => m))); } catch { /* 저장 공간이 없으면 새로고침 때만 사라진다 */ } };
// 번호 동그라미: 결과만이면 빨강, Figma 와 세트면 파랑·빨강 반반
const pubNum = (mark, n) => el('span', 'pubnum' + (mark.left ? ' pair' : ''), String(n));
const pubLoadMarks = (ws) => { try { return JSON.parse(localStorage.getItem('pubmarks:' + ws)) || []; } catch { return []; } };

// 그림을 감싼 칸: 여기에서 드래그하고, 표시가 그 위에 올라간다
function pubCanvas(img, side) {
  const canvas = el('div', 'pubcanvas ' + side);
  canvas.append(img);
  canvas.onpointerdown = (e) => pubDragStart(canvas, side, e);
  return canvas;
}

function pubDragStart(canvas, side, e) {
  const state = pub;
  if (e.button !== 0 || state.running || e.target.closest('.pubpop')) return;
  if (!state.result) return pubSay('결과 화면이 생긴 뒤에 표시할 수 있습니다.', true);
  e.preventDefault();
  const hit = e.target.closest('.pubmark');
  const from = pubPoint(canvas, e);
  const ghost = el('div', 'pubmark ghost ' + side);
  let box = null;
  canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove = (ev) => {
    const to = pubPoint(canvas, ev);
    box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
    pubPlace(ghost, box);
    if (!ghost.parentNode) canvas.append(ghost);
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null;
    ghost.remove();
    // 거의 움직이지 않았으면 클릭: 표시를 눌렀으면 그 내용을 연다
    if (!box || box.w * canvas.clientWidth < 8 || box.h * canvas.clientHeight < 8) {
      const mark = hit && state.marks.find((m) => String(m.id) === hit.dataset.mark);
      if (mark) pubEditMark(state, mark);
      return;
    }
    pubDrawn(state, side, box);
  };
}

function pubDrawn(state, side, box) {
  pubDropEmpty(state);
  if (side === 'left') {
    state.pending = box;
    state.tab = 'result';
    pubSay('이제 오른쪽 결과 화면에서 같은 곳을 드래그해 주세요. (취소: Esc)');
    return pubPaint(state);
  }
  const mark = { id: Date.now(), left: state.pending, right: box, text: '' };
  state.pending = null;
  state.marks.push(mark);
  state.editing = mark.id;
  pubSay('');
  pubMarksPaint(state);
}

// 내용을 저장하지 않은 표시는 다른 일을 시작하면 없앤다
function pubDropEmpty(state) {
  state.marks = state.marks.filter((m) => m.text);
  for (const m of state.marks) delete m.draft;
  state.editing = null;
}

// Esc: 적는 중이거나 짝을 기다리는 중이면 그것만 취소하고 모달은 닫지 않는다
function pubEscape() {
  const state = pub;
  if (!state || (!state.editing && !state.pending)) return false;
  state.pending = null;
  pubDropEmpty(state);
  pubSay('');
  pubMarksPaint(state);
  return true;
}

function pubEditMark(state, mark) {
  pubDropEmpty(state);
  state.pending = null;
  state.editing = mark.id;
  state.tab = 'result';
  pubPaint(state);
  const canvas = state.ui.result.querySelector('.pubcanvas');
  const top = canvas ? mark.right.y * canvas.clientHeight : 0;
  if (canvas && (top < state.ui.result.scrollTop || top > state.ui.result.scrollTop + state.ui.result.clientHeight * 0.6)) state.ui.result.scrollTop = top - state.ui.result.clientHeight / 4;
}

function pubRemoveMark(state, mark) {
  state.marks = state.marks.filter((m) => m !== mark);
  if (state.editing === mark.id) state.editing = null;
  pubSaveMarks(state);
  pubMarksPaint(state);
}

function pubMarkBox(mark, n, box, side) {
  const node = el('div', `pubmark ${side}${mark ? '' : ' wait'}`);
  pubPlace(node, box);
  node.append(el('b', '', String(n)));
  if (mark) {
    node.dataset.mark = mark.id;
    node.title = mark.text;
    node.onpointerenter = () => pubHot(mark.id, true); // 짝이 되는 표시와 목록이 같이 밝아진다
    node.onpointerleave = () => pubHot(mark.id, false);
  }
  return node;
}

function pubMarksPaint(state) {
  if (pub !== state) return;
  for (const side of ['left', 'right']) {
    const canvas = $('pubbody').querySelector('.pubcanvas.' + side);
    if (!canvas) continue;
    for (const old of canvas.querySelectorAll('.pubmark, .pubpop')) old.remove();
    if (state.running) continue;
    state.marks.forEach((mark, i) => {
      if (mark[side]) canvas.append(pubMarkBox(mark, i + 1, mark[side], side));
    });
    if (side === 'left' && state.pending) canvas.append(pubMarkBox(null, state.marks.length + 1, state.pending, side));
    const editing = side === 'right' && state.marks.find((m) => m.id === state.editing);
    if (editing) pubPop(state, editing, state.marks.indexOf(editing) + 1, canvas);
  }
  pubMarksList(state);
}

// 표시 바로 옆에 뜨는 설명 창
function pubPop(state, mark, n, canvas) {
  const pop = el('div', 'pubpop');
  const text = el('textarea');
  text.rows = 4;
  text.spellcheck = false;
  text.value = mark.draft ?? mark.text;
  text.placeholder = mark.left ? '예) 왼쪽처럼 가운데로 맞춰 줘' : '예) 이 부분 간격을 줄여 줘';
  text.oninput = () => { mark.draft = text.value; };
  const save = () => {
    if (!text.value.trim()) return pubSay('고칠 내용을 적어 주세요.', true);
    mark.text = text.value.trim();
    delete mark.draft;
    state.editing = null;
    pubSaveMarks(state);
    pubSay('');
    pubMarksPaint(state);
  };
  const cancel = () => { pubDropEmpty(state); pubMarksPaint(state); };
  text.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(); }
  };
  const head = el('div', 'pubpophead');
  head.append(pubNum(mark, n), el('b', '', mark.left ? 'Figma ↔ 결과 세트' : '결과 화면 수정'), el('small', '', 'Ctrl+Enter 저장'));
  const buttons = el('div', 'pubpopfoot');
  if (mark.text) buttons.append(erdButton('삭제', () => pubRemoveMark(state, mark), 'del'));
  buttons.append(erdButton('취소', cancel, ''), erdButton('저장', save, 'primary'));
  pop.append(head, text, buttons);
  canvas.append(pop);
  // 오른쪽에 자리가 있으면 오른쪽, 없으면 왼쪽, 둘 다 없으면 아래
  const W = canvas.clientWidth, H = canvas.clientHeight, width = pop.offsetWidth, b = mark.right;
  let left = (b.x + b.w) * W + 12, top = b.y * H;
  if (left + width > W) left = b.x * W - width - 12;
  if (left < 0) { left = Math.max(0, W - width - 8); top = (b.y + b.h) * H + 8; }
  Object.assign(pop.style, { left: left + 'px', top: Math.max(0, Math.min(top, H - pop.offsetHeight)) + 'px' });
  text.focus({ preventScroll: true });
}

// 왼쪽 맨 위의 요청 목록
function pubMarksList(state) {
  const side = $('pubbody').querySelector('.pubside');
  if (!side) return;
  const old = side.querySelector('.pubrevise');
  if (!state.result || state.running) return old?.remove();
  const box = el('div', 'pubbox pubrevise');
  const head = el('div', 'pubhead');
  head.append(el('b', '', '수정 요청'));
  if (state.marks.length) head.append(el('span', 'pubcount', String(state.marks.length)));
  box.append(head);
  if (state.pending) box.append(el('div', 'pubwait', '이제 오른쪽에서 같은 곳을 드래그하세요'));
  else if (!state.marks.length) {
    const legend = el('div', 'publegend');
    for (const [kinds, words] of [[['right'], '결과 화면을 드래그'], [['left', 'right'], 'Figma 먼저 → 결과 화면 (세트)']]) {
      const line = el('span');
      const icons = el('span', 'pubboxes');
      for (const kind of kinds) icons.append(el('i', kind));
      line.append(icons, el('span', '', words));
      legend.append(line);
    }
    box.append(legend);
  }
  const list = el('div', 'pubitems');
  state.marks.forEach((mark, i) => {
    const row = el('div', 'pubitem');
    row.dataset.mark = mark.id;
    const remove = erdButton('✕', (e) => { e.stopPropagation(); pubRemoveMark(state, mark); }, 'pubx');
    row.append(pubNum(mark, i + 1), el('span', 'pubtext', mark.text || '적는 중…'), remove);
    row.title = mark.left ? 'Figma 와 결과 화면 세트' : '결과 화면만';
    row.onclick = () => pubEditMark(state, mark);
    row.onpointerenter = () => pubHot(mark.id, true);
    row.onpointerleave = () => pubHot(mark.id, false);
    list.append(row);
  });
  // 드래그 없이 말로만 적어도 된다. 다시 그려도 적던 칸은 그대로 쓴다
  const note = state.noteBox ||= pubNoteBox(state);
  const focused = document.activeElement === note;
  const send = erdButton('', () => pubRevise(state), 'primary pubsend');
  pubPaintSend(state, send);
  if (state.marks.length) box.append(list);
  box.append(note, send);
  if (old) old.replaceWith(box);
  else side.prepend(box);
  if (focused) note.focus({ preventScroll: true });
}

const pubLoadNote = (ws) => { try { return localStorage.getItem('pubnote:' + ws) || ''; } catch { return ''; } };
const pubSaveNote = (state) => { try { localStorage.setItem('pubnote:' + state.ws, state.note); } catch { /* 저장 공간이 없으면 새로고침 때만 사라진다 */ } };
function pubNoteBox(state) {
  const note = el('textarea', 'pubnote');
  note.rows = 3;
  note.placeholder = '드래그 없이 적어도 됩니다. 예) 전체적으로 글자 간격이 좁아';
  note.value = state.note;
  note.oninput = () => { state.note = note.value; pubSaveNote(state); pubPaintSend(state); };
  return note;
}
function pubPaintSend(state, button = $('pubbody').querySelector('.pubsend')) {
  if (!button) return;
  const count = state.marks.filter((m) => m.text).length + (state.note.trim() ? 1 : 0);
  button.textContent = count ? `수정 요청 보내기 (${count})` : '수정 요청 보내기';
  button.disabled = !count;
}

// ───────────── 보낸 요청 ─────────────
// 보낸 표시는 화면에서 지워지므로 따로 남겨 둔다. 저장 공간이 모자라면 오래된 것부터 버린다
const pubLoadSent = (ws) => { try { return JSON.parse(localStorage.getItem('pubsent:' + ws)) || []; } catch { return []; } };
function pubAddSent(state, items) {
  const model = state.models?.list.find((m) => m.value === pubModel(state))?.name || '';
  state.sent = [{ no: (state.sent[0]?.no || 0) + 1, at: Date.now(), model, items }, ...state.sent].slice(0, 20);
  for (let n = state.sent.length; n; n--) {
    try { return localStorage.setItem('pubsent:' + state.ws, JSON.stringify(state.sent.slice(0, n))); } catch { /* 자리가 날 때까지 */ }
  }
}

function pubShotFigure(side, data, caption) {
  const figure = el('figure', side);
  const img = el('img');
  Object.assign(img, { src: 'data:image/jpeg;base64,' + data, alt: caption, draggable: false });
  figure.append(img, el('figcaption', '', caption));
  return figure;
}

function pubPaintSent(state) {
  const box = state.ui.sent;
  const sign = `${state.sent[0]?.at || 0}|${state.running}`;
  if (box.dataset.sign === sign) return; // 그대로면 다시 만들지 않는다 (읽던 위치와 크게 본 그림 유지)
  box.dataset.sign = sign;
  if (!state.sent.length) return box.replaceChildren(el('div', 'pubempty', '수정 요청을 보내면 여기에 회차별로 모입니다.'));
  box.replaceChildren(...state.sent.map((round, i) => {
    const card = el('article', 'pubround');
    const head = el('div', 'pubroundhead');
    const when = new Date(round.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    head.append(el('b', '', `${round.no}차 요청`), el('small', '', [when, round.model].filter(Boolean).join(' · ')));
    if (!i && state.running && state.run && round.at >= state.run.started) {
      const live = el('span', 'publive');
      live.append(el('i', 'erdsdot run'), '반영 중');
      head.append(live);
    }
    card.append(head, ...round.items.map((item, n) => {
      const row = el('div', 'pubreq');
      const body = el('div', 'pubreqbody');
      if (item.whole) { // 표시 없이 말로만 적은 것
        body.append(el('p', '', item.text));
        row.append(el('span', 'pubnum whole', '전체'), body);
        return row;
      }
      const shots = el('div', 'pubshots');
      if (item.left) shots.append(pubShotFigure('left', item.left, 'Figma (원하는 모습)'), el('span', 'pubarrow', '→'));
      shots.append(pubShotFigure('right', item.right, '보낼 때 화면'));
      shots.title = '누르면 크게 보기';
      shots.onclick = () => shots.classList.toggle('big');
      body.append(el('p', '', item.text), shots);
      row.append(pubNum({ left: item.left }, n + 1), body);
      return row;
    }));
    return card;
  }));
}

// ───────────── 보내기 ─────────────
const pubImage = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('화면 그림을 읽지 못했습니다.'));
  img.src = url;
});

// 표시한 곳을 주변과 함께 잘라 테두리를 그린 그림 (AI 에게 보낸다)
function pubCrop(img, box, color, max = 1100) {
  const W = img.naturalWidth, H = img.naturalHeight, pad = Math.round(W * 0.03);
  const x = box.x * W, y = box.y * H, w = box.w * W, h = box.h * H;
  const cx = Math.max(0, x - pad), cy = Math.max(0, y - pad);
  const cw = Math.min(W, x + w + pad) - cx, ch = Math.min(H, y + h + pad) - cy;
  const scale = Math.min(1, max / Math.max(cw, ch));
  const canvas = el('canvas');
  canvas.width = Math.max(1, Math.round(cw * scale));
  canvas.height = Math.max(1, Math.round(ch * scale));
  const g = canvas.getContext('2d');
  g.drawImage(img, cx, cy, cw, ch, 0, 0, canvas.width, canvas.height);
  if (color) {
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.strokeRect((x - cx) * scale, (y - cy) * scale, w * scale, h * scale);
  }
  return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
}

async function pubRevise(state) {
  pubDropEmpty(state);
  const marks = state.marks.slice(0, 12);
  const note = state.note.trim();
  if (!marks.length && !note) return pubSay('고칠 곳을 표시하거나 내용을 적어 주세요.', true);
  if (!state.sid) return pubSay('이어서 요청할 퍼블리싱 대화가 없습니다. 퍼블리싱을 먼저 한 번 실행해 주세요.', true);
  pubSay('요청을 준비하는 중…');
  let payload, whole = null;
  try {
    const result = await pubImage(state.result.url);
    const figma = state.figma && (note || marks.some((m) => m.left)) ? await pubImage(state.figma.url) : null;
    const full = { x: 0, y: 0, w: 1, h: 1 }; // 말로만 적은 요청에는 두 화면 전체를 붙인다
    if (note) whole = { text: note, figmaImage: figma && pubCrop(figma, full, '', 1600), resultImage: pubCrop(result, full, '', 1600) };
    payload = marks.map((m) => ({
      text: m.text,
      right: { x: Math.round(m.right.x * result.naturalWidth), y: Math.round(m.right.y * result.naturalHeight), w: Math.round(m.right.w * result.naturalWidth), h: Math.round(m.right.h * result.naturalHeight) },
      rightImage: pubCrop(result, m.right, '#e5484d'),
      left: m.left && figma ? m.left : null,
      leftImage: m.left && figma ? pubCrop(figma, m.left, '#3b82f6') : null,
    }));
  } catch (error) { return pubSay(error.message, true); }
  pubBegin(state);
  pubSay('같은 대화에 수정 요청을 보냈습니다.');
  try {
    await erdCall('/api/pubRevise', { ws: state.ws, sid: state.sid, model: pubModel(state), route: pubRoute(state), node: state.figma?.id || state.node, marks: payload, note: whole });
    pubAddSent(state, [...marks.map((m, i) => ({ text: m.text, left: payload[i].leftImage, right: payload[i].rightImage })), ...(note ? [{ text: note, whole: true }] : [])]);
    Object.assign(state, { note: '', noteBox: null });
    pubSaveNote(state);
    state.marks = state.marks.filter((m) => !marks.includes(m));
    pubSaveMarks(state);
    pubRemember(state);
    pubConnect(state);
    pubRender();
  } catch (error) {
    state.running = false;
    pubSay(error.message, true);
    pubRender();
  }
}
