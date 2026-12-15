// 파일 변경 보기, 승인·거부
// 줄 단위 비교: 앞뒤의 같은 줄을 먼저 걷어내고, 남은 부분만 가장 긴 공통 줄을 찾는다
function diffLines(before, after) {
  const split = (text) => (text ? text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);
  const a = split(before), b = split(after);
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  const middle = [];
  if (x.length * y.length <= 4e6) {
    const n = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) n[i][j] = x[i] === y[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { middle.push([' ', x[i++]]); j++; }
      else if (i < x.length && (j === y.length || n[i + 1][j] >= n[i][j + 1])) middle.push(['-', x[i++]]);
      else middle.push(['+', y[j++]]);
    }
  } else middle.push(...x.map((l) => ['-', l]), ...y.map((l) => ['+', l]));
  return [...a.slice(0, head).map((l) => [' ', l]), ...middle, ...a.slice(a.length - tail).map((l) => [' ', l])];
}

let diffs = new Map(); // toolCallId + 경로 -> 화면의 변경 카드
let changes = []; // 아직 승인/거부하지 않은 파일

// 바뀐 줄 수와 줄 번호 (수정 후 파일 기준)
function stats(lines) {
  let no = 1, add = 0, del = 0;
  const ranges = [];
  const mark = (n) => {
    const last = ranges.at(-1);
    if (last && n <= last[1] + 1) last[1] = Math.max(last[1], n);
    else ranges.push([n, n]);
  };
  for (const [kind] of lines) {
    if (kind === '+') { add++; mark(no++); }
    else if (kind === '-') { del++; mark(no); }
    else no++;
  }
  const where = ranges.slice(0, 6).map(([a, b]) => (a === b ? a : a + '–' + b)).join(', ') + (ranges.length > 6 ? ' …' : '');
  return { add, del, where: where && where + '행' };
}

function showDiff(toolCallId, c) {
  const key = toolCallId + c.path;
  if (diffs.has(key)) return;
  const lines = c.tooBig ? [] : diffLines(c.oldText, c.newText);
  const { add, del, where } = stats(lines);
  const parts = c.path.split(/[\\/]/);
  const card = el('details', 'diff');
  card.dataset.path = c.path;
  card.open = add + del <= 80;
  const summary = el('summary');
  summary.append(fileIcon(parts.at(-1)), `${parts.at(-1)} `);
  summary.append(el('span', 'add', `+${add} `), el('span', 'del', `−${del}`), el('small', '', [c.oldText == null && !c.tooBig ? '새 파일' : where, parts.slice(-4, -1).join('/')].filter(Boolean).join(' · ')));
  summary.title = c.path;
  const body = el('pre');
  if (c.tooBig) body.append(el('div', 'gap', '파일이 너무 커서 비교를 생략했습니다'));
  // 바뀐 줄 앞뒤 3줄만 보여 준다
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - 3), i + 4).some((l) => l[0] !== ' '));
  let skipped = false, shown = 0, before = 1, after = 1;
  for (let i = 0; i < lines.length && shown < 1000; i++) {
    const [mark, line] = lines[i];
    const number = mark === '-' ? before : after;
    if (mark !== '+') before++;
    if (mark !== '-') after++;
    if (!near[i]) { skipped = true; continue; }
    if (skipped) body.append(el('div', 'gap', '⋯'));
    skipped = false;
    shown++;
    const row = el('div', mark === '+' ? 'add' : mark === '-' ? 'del' : '');
    row.append(el('i', '', number), `${mark} ${line}`);
    body.append(row);
  }
  if (shown === 1000) body.append(el('div', 'gap', '… 이후는 생략했습니다'));
  card.append(summary, body);
  diffs.set(key, card);
  $('chat').append(card);
  $('home').hidden = true;
  scroll($('stage'));
}

function renderReview() {
  const box = $('review');
  box.hidden = !changes.length;
  box.replaceChildren();
  if (!changes.length) return;
  const counted = changes.map((c) => ({ ...c, ...(c.tooBig ? { add: 0, del: 0, where: '큰 파일' } : stats(diffLines(c.before, c.after))) }));
  const button = (text, cls, file, accept) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.disabled = busy || !ready;
    b.onclick = () => post('review', { file, accept });
    return b;
  };
  const sum = (key) => counted.reduce((n, c) => n + c[key], 0);
  const head = el('div', 'head');
  const title = el('span', 'name', `변경 파일 ${counted.length}개 `);
  title.append(el('span', 'add', `+${sum('add')} `), el('span', 'del', `−${sum('del')}`));
  head.append(title, button('모두 거부', '', null, false), button('모두 승인', 'ok', null, true));
  box.append(head);
  for (const c of counted) {
    const row = el('div');
    const parts = c.file.split(/[\\/]/);
    const name = el('span', 'name', parts.at(-1));
    name.title = c.file;
    name.append(el('small', '', [c.isNew ? '새 파일' : c.where, parts.slice(-3, -1).join('/')].filter(Boolean).join(' · ')));
    name.onclick = () => {
      closeFile();
      const card = [...diffs.values()].filter((d) => d.dataset.path === c.file).at(-1);
      if (card) { stick = false; card.open = true; card.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    };
    row.append(name, el('span', 'add', '+' + c.add), el('span', 'del', '−' + c.del), button('거부', '', c.file, false), button('승인', 'ok', c.file, true));
    box.append(row);
  }
}
