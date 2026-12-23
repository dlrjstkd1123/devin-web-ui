// 퍼블리싱 화면의 승인·거부. 대화 화면과 같은 기능이다: 승인은 그대로 두기, 거부는 고치기 전으로 되돌리기
const pubPending = (run) => [...(run?.unreviewed || [])].filter((file) => run.files.has(file));
const pubOpenTalk = (state) => erdCall('/api/open', { sid: state.sid, cwd: state.ws, workspace: state.ws });

// 승인 안 한 변경을 서버에서 다시 읽는다. 대화 화면에서 이미 눌렀거나 서버를 다시 켰을 수 있다
async function pubSyncReview(state) {
  if (!state.sid || state.running) return;
  try { await pubOpenTalk(state); } catch { return; }
  const list = await new Promise((resolve) => {
    const stream = new EventSource('/events?sid=' + encodeURIComponent(state.sid));
    let changes = [];
    const done = (value) => { stream.close(); resolve(value); };
    stream.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.type === 'changes') changes = e.list;
      else if (e.type === 'loaded') done(changes);
    };
    stream.onerror = () => done(null);
  });
  if (!list || state.running) return;
  if (!state.run) { state.run = pubRunData(); state.run.ended = state.run.started; }
  for (const c of list) {
    const old = state.run.files.get(c.file);
    if (!old || old.before !== c.before || old.after !== c.after) state.run.files.set(c.file, { before: c.before, after: c.after, tooBig: c.tooBig, pending: false });
  }
  state.run.unreviewed = new Set(list.map((c) => c.file));
  if (pub === state && $('pubmodal').open) pubPaint(state);
}

async function pubReview(state, file, accept) {
  if (state.reviewing || state.running) return;
  state.reviewing = true;
  pubPaint(state);
  const targets = file ? [file] : pubPending(state.run);
  let failed = '';
  try {
    await pubOpenTalk(state);
    await erdCall('/api/review', { sid: state.sid, file, accept });
  } catch (error) { failed = error.message; }
  await pubSyncReview(state);
  const done = targets.filter((f) => !state.run.unreviewed.has(f));
  for (const f of done) state.run.reviewed.set(f, accept);
  state.reviewing = false;
  const said = accept ? `${done.length}개 파일을 승인했습니다.` : `${done.length}개 파일을 되돌렸습니다.`;
  pubSay(failed || said, Boolean(failed));
  pubPaint(state);
  if (!accept && done.length) { // 되돌린 모습이 결과 화면에도 보이게 다시 찍는다
    await new Promise((r) => setTimeout(r, 1500)); // 개발 서버가 반영할 틈
    await pubCaptureResult(state, true);
    pubSay(failed || `${done.length}개 파일을 되돌리고 결과 화면을 다시 캡처했습니다.`, Boolean(failed));
  }
}

// 되돌리면 다시 살릴 수 없으므로 두 번 눌러야 한다
function pubArm(button, go) {
  if (button.dataset.armed) return go();
  const label = button.textContent;
  button.dataset.armed = '1';
  button.textContent = '한 번 더 누르면 되돌림';
  setTimeout(() => { delete button.dataset.armed; button.textContent = label; }, 3000);
}

// 오른쪽 칸 아래: 어느 탭에서든 한 번에 승인·거부
function pubPaintReview(state) {
  const box = state.ui.review;
  const pending = state.running ? [] : pubPending(state.run);
  box.hidden = !pending.length;
  const sign = `${pending.join()}|${Boolean(state.reviewing)}|${state.tab === 'code'}`;
  if (box.dataset.sign === sign) return;
  box.dataset.sign = sign;
  if (!pending.length) return box.replaceChildren();
  let add = 0, del = 0;
  for (const file of pending) {
    const f = state.run.files.get(file);
    if (f.tooBig) continue;
    const count = stats(diffLines(f.before, f.after));
    add += count.add;
    del += count.del;
  }
  const title = el('span', 'pubreviewname');
  title.title = pending.join('\n');
  title.append(el('b', '', `승인 기다리는 파일 ${pending.length}개`), el('span', 'add', `+${add}`), el('span', 'del', `−${del}`), el('small', '', '거부하면 승인 안 한 변경이 모두 되돌아갑니다 (처음 퍼블리싱 포함)'));
  const see = erdButton('코드 보기', () => { state.tab = 'code'; pubPaint(state); }, 'pubmini');
  see.hidden = state.tab === 'code';
  const no = erdButton('모두 거부', () => pubArm(no, () => pubReview(state, null, false)), 'pubmini');
  const ok = erdButton('모두 승인', () => pubReview(state, null, true), 'pubmini ok');
  no.disabled = ok.disabled = Boolean(state.reviewing);
  box.replaceChildren(title, see, no, ok);
}

// 코드 탭의 파일마다 승인·거부
function pubPaintActs(state, card, file) {
  const run = state.run;
  const waiting = run.unreviewed.has(file);
  const done = !waiting && run.reviewed.has(file) ? run.reviewed.get(file) : null;
  const sign = `${waiting && !state.running}|${done}|${Boolean(state.reviewing)}`;
  if (card.acts.dataset.sign === sign) return;
  card.acts.dataset.sign = sign;
  card.node.classList.toggle('rejected', done === false);
  if (done !== null) {
    const tag = el('span', 'pubdone');
    if (done) tag.append(el('i', 'erdsdot ok'), '승인함');
    else tag.textContent = '되돌림';
    return card.acts.replaceChildren(tag);
  }
  if (!waiting || state.running) return card.acts.replaceChildren();
  const press = (text, cls, accept) => {
    // 버튼을 눌러도 파일이 접히지 않게
    const b = erdButton(text, (e) => { e.preventDefault(); e.stopPropagation(); pubReview(state, file, accept); }, cls);
    b.disabled = Boolean(state.reviewing);
    return b;
  };
  card.acts.replaceChildren(press('거부', 'pubmini', false), press('승인', 'pubmini ok', true));
}
