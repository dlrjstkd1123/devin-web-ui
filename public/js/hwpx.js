// 보고서 만들기: 업무 내용 → 구성 초안 → 검토·수정 → 회사 양식 HWPX (결과는 바탕화면)
let hwpx = null; // 열 때마다 새로 시작한다
const hwpxTypes = [['bullet', '◦ 중항목'], ['arrow', '→ 추가 설명'], ['number', '1. 번호']];

const hwpxSay = (text, bad) => { $('hwpxmsg').textContent = text || ''; $('hwpxmsg').classList.toggle('bad', Boolean(bad)); };

function openHwpx() {
  hwpx = hwpx || { step: 0, text: '', model: '', report: null, result: null };
  hwpxSay('');
  $('hwpxmodal').showModal();
  hwpxRender();
  if (!erdModelList) erdCall('/api/erdModels', {}).then((r) => { erdModelList = r.list; if (hwpx?.step === 0) hwpxRender(); }).catch(() => {});
}

// 지금 열려 있는 대화 전체가 보고서의 자료다. 그중 무엇을 쓸지는 아래 요청에 적는다
function hwpxChat() {
  const lines = [...$('chat').querySelectorAll('.msg.user, .msg.agent')].map((m) => `[${m.classList.contains('user') ? '요청' : '작업'}] ${m.textContent.trim()}`).filter((l) => l.length > 5);
  return { count: lines.length, text: lines.join('\n\n').slice(-30000) };
}

function hwpxRender() {
  const body = $('hwpxbody');
  body.replaceChildren();
  [...$('hwpxsteps').children].forEach((li, i) => { li.classList.toggle('on', i === hwpx.step); li.classList.toggle('can', i < hwpx.step && !hwpx.busy); li.onclick = () => { if (i < hwpx.step && !hwpx.busy && (i < 2 || hwpx.result)) { hwpx.step = i; hwpxRender(); } }; });
  if (hwpx.step === 0) hwpxWriteStep(body);
  else if (hwpx.step === 1) hwpxReviewStep(body);
  else hwpxDoneStep(body);
  hwpxButtons();
}

// ① 내용
function hwpxWriteStep(body) {
  const chat = hwpxChat();
  const row = el('div', 'erdrow');
  const model = el('label', '', '구성할 모델');
  const list = erdModelList || choices(option('model')).map((o) => ({ value: o.value, name: o.name }));
  model.append(erdSelect([['', '무료 모델 (자동)'], ...list.map((o) => [o.value, `${o.name}${isFree(prices[o.value]) ? ' · 무료' : ''}`])], hwpx.model, (v) => { hwpx.model = v; }));
  row.append(model);
  body.append(row);
  const title = document.querySelector('#tabs .tab.on')?.textContent.replace(/✕/g, '').trim();
  const use = chat.count > 0 && hwpx.useChat !== false;
  const src = el('div', 'hwpxsrc' + (use ? ' on' : ''));
  const label = el('span', '', !chat.count ? '열려 있는 대화가 없어 아래에 적은 내용만으로 구성합니다.'
    : use ? `지금 열린 대화${title ? ` “${title.slice(0, 40)}”` : ''} 의 내용 ${chat.count}개를 자료로 씁니다.`
    : '대화는 쓰지 않고 아래에 적거나 붙여넣은 내용만으로 구성합니다.');
  src.append(label);
  if (chat.count) {
    const toggle = el('button', 'switch' + (use ? ' on' : ''));
    toggle.type = 'button';
    toggle.title = use ? '이 대화를 자료로 쓰지 않기' : '이 대화를 자료로 쓰기';
    toggle.onclick = () => { hwpx.useChat = !use; hwpxRender(); };
    src.append(toggle);
  }
  body.append(src);
  const text = el('textarea');
  text.id = 'hwpxtext';
  text.value = hwpx.text;
  text.placeholder = use
    ? '대화 중 어떤 내용으로 보고서를 쓸지 적어 주세요. 다른 내용이 섞여 있어도 여기에 적은 것만 씁니다.\n예) 로그인 세션 만료 오류를 고친 부분만 작업 결과 보고서로 써 줘. 원인과 조치 결과 중심으로.'
    : '무슨 일을 했는지 평소 말하듯이 적어 주세요.\n예) PostgreSQL 업그레이드 결과 보고서 만들어줘. 오전에 운영서버를 내려서 작업했고, 작업 후 API 와 주요 화면을 확인했는데 이상 없었어.';
  text.oninput = () => { hwpx.text = text.value; hwpxButtons(); };
  body.append(text, el('p', 'erdnote', '적지 않은 시간·수치·결과는 AI 가 지어내지 않습니다. 다음 단계에서 고칠 수 있습니다.'));
}

// ② 검토: 제목·대항목·중항목·본문을 고친다
function hwpxReviewStep(body) {
  const report = hwpx.report;
  const title = el('input', 'hwpxtitle');
  title.value = report.title;
  title.placeholder = '보고서 제목';
  title.oninput = () => { report.title = title.value; hwpxButtons(); };
  body.append(el('label', 'hwpxlab', '제목'), title);
  report.sections.forEach((section, si) => {
    const box = el('section', 'hwpxsec');
    const head = el('div', 'hwpxsechead');
    const name = el('input');
    name.value = section.title;
    name.oninput = () => { section.title = name.value; hwpxButtons(); };
    head.append(el('b', '', `${si + 1}.`), name, erdButton('✕', () => { report.sections.splice(si, 1); hwpxRender(); }, 'erddel'));
    box.append(head);
    section.items.forEach((item, ii) => {
      const row = el('div', 'hwpxitem');
      const kind = erdSelect(ii === 0 ? hwpxTypes.filter(([v]) => v !== 'arrow') : hwpxTypes, item.type, (v) => { item.type = v; if (v !== 'bullet') delete item.subject; else item.subject = item.subject || ''; hwpxRender(); });
      const parts = el('div', 'hwpxparts');
      if (item.type === 'bullet') {
        const subject = el('input', 'hwpxsub');
        subject.value = item.subject || '';
        subject.placeholder = '중항목 제목 (비워도 됨)';
        subject.oninput = () => { item.subject = subject.value; };
        parts.append(subject);
      }
      const content = el('textarea');
      content.value = item.content;
      content.rows = Math.max(2, Math.ceil(item.content.length / 70));
      content.oninput = () => { item.content = content.value; hwpxButtons(); };
      parts.append(content);
      row.append(kind, parts, erdButton('✕', () => { section.items.splice(ii, 1); hwpxRender(); }, 'erddel'));
      box.append(row);
    });
    box.append(erdButton('＋ 항목 추가', () => { section.items.push({ type: 'bullet', subject: '', content: '' }); hwpxRender(); }, 'hwpxadd'));
    body.append(box);
  });
  body.append(erdButton('＋ 대항목 추가', () => { report.sections.push({ title: '', items: [{ type: 'bullet', subject: '', content: '' }] }); hwpxRender(); }, 'hwpxadd'));
}

// ③ 완료
function hwpxDoneStep(body) {
  const { file, desktop } = hwpx.result;
  const name = file.split(/[\\/]/).at(-1);
  const card = el('div', 'hwpxdone');
  card.append(el('i', 'sd'), el('b', '', desktop ? '바탕화면에 만들었습니다' : '만들었습니다 (바탕화면에 복사하지 못했습니다)'), el('span', 'hwpxname', name));
  const actions = el('div', 'hwpxacts');
  actions.append(
    erdButton('한글에서 열기', () => erdCall('/api/hwpxOpen', { file }).catch((e) => hwpxSay(e.message, true)), 'primary'),
    erdButton('폴더에서 보기', () => erdCall('/api/hwpxReveal', { file }).catch((e) => hwpxSay(e.message, true))),
    erdButton('새 보고서', () => { hwpx = { step: 0, text: '', model: hwpx.model, report: null, result: null }; hwpxRender(); }));
  body.append(card, el('p', 'erdnote', file), actions);
}

function hwpxButtons() {
  const step = hwpx.step, busy = Boolean(hwpx.busy);
  $('hwpxprev').hidden = step === 0 || step === 2;
  $('hwpxprev').disabled = busy;
  $('hwpxnext').hidden = step === 2;
  $('hwpxnext').textContent = busy ? '취소' : step === 0 ? '구성하기' : '파일 만들기';
  const ready = step === 0 ? hwpx.text.trim() : hwpx.report?.title.trim() && hwpx.report.sections.length && hwpx.report.sections.every((s) => s.title.trim() && s.items.length && s.items.every((i) => i.content.trim()));
  $('hwpxnext').disabled = !busy && !ready;
}

async function hwpxRun(label, work) {
  const state = hwpx;
  state.busy = Date.now();
  state.timer = setInterval(() => { if (hwpx === state) hwpxSay(`${label}… ${Math.round((Date.now() - state.busy) / 1000)}초`); }, 1000);
  hwpxSay(`${label}…`);
  hwpxButtons();
  try { await work(state); } catch (error) { if (hwpx === state) hwpxSay(error.message, true); }
  clearInterval(state.timer);
  state.busy = 0;
  if (hwpx === state) hwpxRender();
}

const hwpxDraft = () => hwpxRun('보고서를 구성하는 중', async (state) => {
  state.rid = Math.random().toString(36).slice(2);
  const result = await erdCall('/api/hwpxDraft', { text: state.text, chat: hwpx.useChat === false ? '' : hwpxChat().text, model: state.model, rid: state.rid });
  if (result.cancelled) return hwpxSay('');
  state.report = result.report;
  state.step = 1;
  hwpxSay('');
});

const hwpxMake = () => hwpxRun('HWPX 파일을 만드는 중', async (state) => {
  state.result = await erdCall('/api/hwpxMake', { report: state.report });
  state.step = 2;
  hwpxSay('');
});

$('hwpxclose').onclick = () => dropClose($('hwpxmodal'));
$('hwpxmodal').addEventListener('close', () => { if (hwpx?.busy && hwpx.rid) erdCall('/api/rewriteCancel', { rid: hwpx.rid }).catch(() => {}); });
$('hwpxmodal').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); dropClose($('hwpxmodal')); } });
$('hwpxprev').onclick = () => { hwpx.step -= 1; hwpxSay(''); hwpxRender(); };
$('hwpxnext').onclick = () => {
  if (hwpx.busy) return void erdCall('/api/rewriteCancel', { rid: hwpx.rid }).catch(() => {});
  if (hwpx.step === 0) hwpxDraft(); else hwpxMake();
};

registerTool({ name: '보고서 만들기', hint: '업무 내용을 회사 양식 HWPX 로 만들어 바탕화면에 저장', open: openHwpx });
