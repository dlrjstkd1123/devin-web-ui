// 대화 글, 상태 바
// 하단 바: 지금 돌아가는 MCP, 없으면 로드된 스킬
function renderNow() {
  const running = [...calls.values()].filter((c) => c.status === 'running').at(-1);
  const key = [...loadedNow.keys()].at(-1);
  const skill = key && skillName(key);
  const last = busy || skill ? null : [...calls.values()].at(-1);
  const name = running?.server || skill || last?.server || 'devin';
  const mark = $('nowcover');
  mark.classList.add('logo');
  if (!mark.querySelector('img')) mark.replaceChildren(Object.assign(new Image(), { src: '/logo.png', alt: '' }));
  $('nowtitle').textContent = running ? `${running.server} · ${running.tool}` : skill || (last ? `${last.server} · ${last.tool}` : busy ? '생각하는 중' : '대기 중');
  $('nowsub').textContent = running ? 'MCP 실행 중' : skill ? (busy ? '스킬 적용 중' : '이번 요청에서 사용한 스킬') : (last ? '이번 요청에서 사용한 MCP' : busy ? 'Devin 작업 중' : '요청을 보내면 여기에 표시됩니다');
  $('now').classList.toggle('busy', busy);
}

// 답변의 코드 블록, **굵게**, `코드` 만 꾸민다 (textContent 만 사용)
// 굵은 글씨, 코드, 제목
// 글 속의 <br> 은 태그 글자가 아니라 줄바꿈으로 (표 칸 안에서 줄을 나눌 때 쓴다)
function appendText(node, s) {
  s.split(/<br\s*\/?>/i).forEach((t, k) => { if (k) node.append(el('br')); if (t) node.append(t); });
}
function renderInline(node, text) {
  for (const piece of text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)) {
    if (/^\*\*.+\*\*$/.test(piece)) node.append(el('strong', '', piece.slice(2, -2)));
    else if (/^`.+`$/.test(piece)) node.append(el('code', '', piece.slice(1, -1)));
    else piece.split(/^(#{1,4} .*)$/m).forEach((s, j) => (j % 2 ? node.append(el('h3', '', s.replace(/^#+ /, ''))) : appendText(node, s)));
  }
}

// | 로 된 표. 칸 안의 \| 는 글자 | 다
function tableOf(lines) {
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const table = el('table');
  [lines[0], ...lines.slice(2)].forEach((line, i) => {
    const row = el('tr');
    for (const text of cells(line)) {
      const cell = el(i ? 'td' : 'th');
      renderInline(cell, text);
      row.append(cell);
    }
    table.append(row);
  });
  const wrap = el('div', 'mdtable');
  wrap.append(table);
  return wrap;
}

function renderText(node, raw) {
  node.replaceChildren();
  // 조각 순서: 글, 언어, 코드, 닫는 줄
  raw.split(/```([^\n]*)\n?/).forEach((part, i, all) => {
    if (i % 4 === 1 || i % 4 === 3) return;
    if (i % 4 === 2) {
      const lang = all[i - 1].trim().toLowerCase();
      const ext = { javascript: 'js', typescript: 'ts', python: 'py', bash: 'sh', shell: 'sh', yaml: 'yml', kotlin: 'kt' }[lang] || lang;
      const pre = el('pre');
      pre.append(highlight('code.' + ext, part));
      return node.append(pre);
    }
    // 머리줄 + 구분줄(|---|) + 내용 줄이 이어지면 표로 그린다
    const pieces = part.split(/((?:^|(?<=\n))[ \t]*\|[^\n]*\|[ \t]*\n[ \t]*\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*(?:\n[ \t]*\|[^\n]*\|[ \t]*(?=\n|$))*\n?)/);
    pieces.forEach((piece, j) => {
      if (j % 2) node.append(tableOf(piece.trim().split('\n')));
      else if (piece) renderInline(node, piece);
    });
  });
}

function addMessage(cls, text) {
  const node = el('div', 'msg ' + cls, text);
  if (ready) node.classList.add('fresh');
  $('chat').append(node);
  $('home').hidden = true;
  scroll($('stage'));
  return node;
}

let timer = null;

// 상태 글자에 맞춰 점 색을 바꾼다 (글자를 직접 넣는 곳이 여러 군데라 여기서 한 번에 본다)
new MutationObserver(() => {
  const text = $('status').textContent;
  $('status').dataset.state = /응답 없음|중지됨/.test(text) ? 'warn' : /대기 중|시작하세요/.test(text) ? 'idle' : 'busy';
}).observe($('status'), { childList: true });
let since = 0; // 이번 작업이 시작된 때
function setState(text) {
  $('status').textContent = text;
  clearInterval(timer);
  if (!busy) since = 0;
  else {
    // 걸린 시간을 보여 주고, 오래 조용하면 멈춘 건지 알 수 있게 알린다.
    since ||= Date.now();
    lastSignal = Date.now();
    timer = setInterval(() => {
      const quiet = Math.round((Date.now() - lastSignal) / 1000);
      const s = Math.floor((Date.now() - since) / 1000);
      $('status').textContent = quiet < 30 ? `${text} ${s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`}` : `Devin 응답 없음 ${quiet}초 · '중지' 후 다시 시도`;
    }, 1000);
  }
  $('send').disabled = busy || (Boolean(sid) && !ready); // 대화가 없으면 보내면서 만든다
  $('stop').disabled = !busy;
  $('mode').disabled = !ready;
  renderChips();
  renderNow();
  renderReview();
}

function source(path) {
  if (/[\\/]plugins[\\/]cache[\\/]/i.test(path)) return '플러그인';
  if (/[\\/]\.codeium[\\/]/i.test(path)) return 'windsurf';
  if (/[\\/](devin|cognition)[\\/]skills/i.test(path)) return 'devin';
  if (/[\\/]\.(devin|cognition)[\\/]/i.test(path)) return '프로젝트';
  if (/[\\/]\.agents[\\/]/i.test(path)) return 'agents';
  return '기타';
}

// 답변 옆의 '쉽게 보기 / 요약'. 누를 때만 무료 모델이 다시 쓰고, 만든 것은 기억해 둔다
const rewrites = new Map();
const rewriting = new Map(); // rid -> 도착한 글을 받는 곳
let reviewed = false; // 이번 요청에서 리뷰를 돌렸는가
const unchecked = new Set(); // 리뷰 뒤에 고친 파일
function trackReview(u) {
  const input = u.rawInput || {};
  if (/review/i.test(input.profile || '') || (input.profile && /리뷰|검토|검수/.test(input.title || ''))) reviewed = true;
  else if (reviewed) for (const c of u.content || []) if (c.type === 'diff') unchecked.add(c.path.split(/[\\/]/).at(-1));
}
function resetReview() {
  reviewed = false;
  unchecked.clear();
}

function recheckButton() {
  const files = [...unchecked].join(', ');
  const button = el('button', 'recheck', '↻ 다시 리뷰');
  button.type = 'button';
  button.title = '리뷰 뒤에 고친 파일은 다시 검사하지 않았습니다: ' + files;
  button.onclick = async () => {
    if (busy) return;
    button.disabled = true;
    if (!(await post('prompt', { text: '방금 수정한 파일만 다시 리뷰해줘: ' + files }))) button.disabled = false;
  };
  return button;
}

function addAnswerTools() {
  const answers = [];
  for (let node = $('chat').lastElementChild; node && !node.matches('.msg.user, .answertools'); node = node.previousElementSibling) {
    if (node.matches('.msg.agent') && node.raw) answers.unshift(node.raw);
  }
  if (!answers.length) return;
  const text = answers.join('\n\n');
  const box = el('div', 'answertools');
  const panels = new Map(); // mode -> 결과 창
  const buttons = [['easy', '쉽게 보기'], ['summary', '요약']].map(([mode, label]) => {
    const button = el('button', '', label);
    button.type = 'button';
    button.title = '무료 모델로 다시 씁니다';
    button.onclick = () => {
      const open = !button.classList.contains('on');
      for (const other of buttons) other.classList.remove('on');
      for (const panel of panels.values()) panel.hidden = true;
      if (!open) return;
      button.classList.add('on');
      if (!panels.has(mode)) {
        panels.set(mode, el('div', 'msg rewrite'));
        box.append(panels.get(mode));
        fillRewrite(panels.get(mode), { text, mode, label, close: () => { panels.get(mode).remove(); panels.delete(mode); button.classList.remove('on'); } });
      }
      panels.get(mode).hidden = false;
    };
    return button;
  });
  if (unchecked.size && $('reviewlimit').value !== '0') box.append(el('span', 'recheckinfo', `수정한 파일 ${unchecked.size}개는 재검사 안 함`), recheckButton());
  box.append(...buttons);
  $('chat').append(box);
  resetReview();
}

async function fillRewrite(panel, { text, mode, label, close }) {
  const key = mode + '\n' + text;
  const body = el('div');
  const foot = el('small');
  const show = (result) => {
    renderText(body, result.text);
    foot.className = '';
    foot.replaceChildren(label + ' · 무료 모델 ' + result.model);
  };
  panel.append(body, foot);
  if (rewrites.has(key)) return show(rewrites.get(key));
  // 쓰는 동안: 지난 시간과 취소 버튼, 글은 오는 대로 보여준다
  const rid = Date.now().toString(36) + Math.random().toString(36).slice(2);
  const state = el('span');
  const cancel = el('button', '', '취소');
  cancel.type = 'button';
  cancel.onclick = () => { cancel.disabled = true; post('rewriteCancel', { rid }); };
  foot.className = 'working';
  foot.append(state, cancel);
  const started = Date.now();
  const tick = () => { state.textContent = `무료 모델이 ${body.textContent ? '쓰는' : '생각하는'} 중… ${Math.floor((Date.now() - started) / 1000)}초`; };
  tick();
  const clock = setInterval(tick, 500);
  let partial = '';
  rewriting.set(rid, (piece) => { partial += piece; renderText(body, partial); tick(); });
  const result = await post('rewrite', { text, mode, rid });
  clearInterval(clock);
  rewriting.delete(rid);
  if (!result?.text) return close();
  rewrites.set(key, result);
  show(result);
}

// 승인·되돌림·스킬 로드 알림: 동그란 아이콘 + 제목 + 이름표
const NOTE_ICONS = { ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', undo: '<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4"/>' };
function addNote(kind, label, items) {
  const node = addMessage('note ' + kind, '');
  const badge = el('i', 'nmark');
  if (kind === 'ok') badge.classList.add('dot');   // 성공은 체크 대신 초록 점
  else badge.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NOTE_ICONS[kind]}</svg>`;
  node.append(badge, el('b', '', label), ...items.map(([name, path]) => {
    const chip = el('span', 'chip', name);
    if (path) chip.title = path;
    return chip;
  }));
  return node;
}
