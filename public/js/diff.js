// 파일 변경 보기, 승인·거부
// 가장 적게 고쳐서 x 를 y 로 만드는 순서 (Myers). 4000 줄 넘게 다르면 포기하고 null
function middleDiff(x, y) {
  const n = x.length, m = y.length, max = Math.min(n + m, 4000), zero = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  const down = (get, k, d) => k === -d || (k !== d && get(k - 1) < get(k + 1));
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(zero - d, zero + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let i = down((c) => v[zero + c], k, d) ? v[zero + k + 1] : v[zero + k - 1] + 1;
      while (i < n && i - k < m && x[i] === y[i - k]) i++;
      v[zero + k] = i;
      if (i >= n && i - k >= m) return walkBack(x, y, trace, down);
    }
  }
  return null;
}
function walkBack(x, y, trace, down) {
  const out = [];
  let i = x.length, j = y.length;
  for (let d = trace.length - 1; d >= 0; d--) {
    const get = (k) => trace[d][k + d];
    const k = i - j;
    const insert = d > 0 && down(get, k, d);
    const prevI = d ? get(insert ? k + 1 : k - 1) : 0;
    const prevJ = d ? prevI - (insert ? k + 1 : k - 1) : 0;
    const startI = d ? prevI + (insert ? 0 : 1) : 0;
    while (i > startI) { out.push([' ', x[--i]]); j--; }
    if (d) out.push(insert ? ['+', y[prevJ]] : ['-', x[prevI]]);
    i = prevI;
    j = prevJ;
  }
  return out.reverse();
}

// 줄 단위 비교: 앞뒤의 같은 줄을 먼저 걷어내고 남은 부분만 비교한다
function diffLines(before, after) {
  const split = (text) => (text ? text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);
  const a = split(before), b = split(after);
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  const middle = middleDiff(x, y) || [...x.map((l) => ['-', l]), ...y.map((l) => ['+', l])];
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

function diffBody(name, oldText, newText) {
  const plain = (text) => String(text || '').replace(/\r\n/g, '\n');
  const oldCode = codeLines(name, plain(oldText));
  const newCode = codeLines(name, plain(newText));
  const lines = diffLines(oldText, newText);
  const body = el('pre');
  // 바뀐 줄 앞뒤 3줄만 보여 준다
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - 3), i + 4).some((l) => l[0] !== ' '));
  let skipped = false, before = 1, after = 1;
  for (let i = 0; i < lines.length; i++) {
    const [mark, line] = lines[i];
    const number = mark === '-' ? before : after;
    if (mark !== '+') before++;
    if (mark !== '-') after++;
    if (!near[i]) { skipped = true; continue; }
    if (skipped) body.append(el('div', 'gap', '⋯'));
    skipped = false;
    const row = el('div', mark === '+' ? 'add' : mark === '-' ? 'del' : '');
    row.append(el('i', '', number), `${mark} `, ...((mark === '-' ? oldCode : newCode)[number - 1] || [line]));
    body.append(row);
  }
  return body;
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
  const body = c.tooBig ? el('pre') : diffBody(parts.at(-1), c.oldText, c.newText);
  if (c.tooBig) body.append(el('div', 'gap', '파일이 너무 커서 비교를 생략했습니다'));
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
    row.append(name, el('span', 'add', c.tooBig ? '+?' : '+' + c.add), el('span', 'del', c.tooBig ? '−?' : '−' + c.del), button('거부', '', c.file, false), button('승인', 'ok', c.file, true));
    box.append(row);
  }
}
