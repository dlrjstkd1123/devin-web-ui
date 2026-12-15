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
function renderText(node, raw) {
  node.replaceChildren();
  raw.split(/```[^\n]*\n?/).forEach((part, i) => {
    if (i % 2) return node.append(el('pre', '', part));
    for (const piece of part.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)) {
      if (/^\*\*.+\*\*$/.test(piece)) node.append(el('strong', '', piece.slice(2, -2)));
      else if (/^`.+`$/.test(piece)) node.append(el('code', '', piece.slice(1, -1)));
      else piece.split(/^(#{1,4} .*)$/m).forEach((t, j) => node.append(j % 2 ? el('h3', '', t.replace(/^#+ /, '')) : t));
    }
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
function setState(text) {
  $('status').textContent = text;
  clearInterval(timer);
  if (busy) {
    // 응답이 늦어도 멈춘 건지 알 수 있게 마지막 신호 이후 시간을 보여 준다.
    lastSignal = Date.now();
    timer = setInterval(() => {
      const quiet = Math.round((Date.now() - lastSignal) / 1000);
      $('status').textContent = quiet < 30 ? `${text} ${quiet}초` : `Devin 응답 없음 ${quiet}초 · '중지' 후 다시 시도`;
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
  box.append(...buttons);
  $('chat').append(box);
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
  const badge = el('i', 'badge');
  badge.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NOTE_ICONS[kind]}</svg>`;
  node.append(badge, el('b', '', label), ...items.map(([name, path]) => {
    const chip = el('span', 'chip', name);
    if (path) chip.title = path;
    return chip;
  }));
  return node;
}
