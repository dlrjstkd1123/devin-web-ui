// 여러 곳 동시 편집: 휠 버튼 드래그(세로 선택), Ctrl+Alt+Shift+J(같은 글자 모두 선택)
// 글자는 안 보이는 입력칸에서 받아 모든 자리에 넣는다. 그래야 한글을 조합하는 중에도 모든 줄에 같이 보인다
let multi = null; // { path, original, base, shown, ranges: [{a, h}], primary, touched, pieces }
const proxy = document.createElement('textarea');
proxy.id = 'multiinput';
proxy.spellcheck = false;
proxy.autocomplete = 'off';
$('edit').append(proxy);

const from = (r) => Math.min(r.a, r.h);
const to = (r) => Math.max(r.a, r.h);

// 각 자리에 입력한 글을 넣은 결과와, 넣은 글 뒤의 커서 위치
function compose() {
  let text = '', last = 0;
  const carets = multi.ranges.map((r, i) => {
    text += multi.base.slice(last, from(r)) + (multi.pieces ? multi.pieces[i] : proxy.value);
    last = to(r);
    return text.length;
  });
  return { text: text + multi.base.slice(last), carets };
}

function commit() {
  if (!multi.touched) return;
  const { text, carets } = compose();
  Object.assign(multi, { base: text, ranges: carets.map((c) => ({ a: c, h: c })), touched: false, pieces: null });
  proxy.value = '';
}

function apply(pieces) {
  multi.touched = true;
  if (pieces) multi.pieces = pieces;
  const { text } = compose();
  $('editor').value = text;
  multi.shown = text;
  edited();
  decorate();
}

// 색칠해 둔 글자 조각들에서 글자 위치를 찾는다
function textParts() {
  const parts = [];
  const walk = document.createTreeWalker($('source'), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(), start = 0; node; start += node.length, node = walk.nextNode()) parts.push({ node, start });
  return (offset) => {
    let low = 0, high = parts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (parts[mid].start <= offset) low = mid; else high = mid - 1; }
    return [parts[low].node, offset - parts[low].start];
  };
}

function decorate() {
  CSS.highlights?.delete('multi');
  const carets = multi.touched ? compose().carets : multi.ranges.map((r) => r.h);
  // 뒤에서부터 끼워 넣어야 앞쪽 위치가 밀리지 않는다
  let at = textParts(), primary;
  for (let i = carets.length - 1; i >= 0; i--) {
    const mark = el('i', 'mc');
    const range = new Range();
    range.setStart(...at(carets[i]));
    range.insertNode(mark);
    if (i === multi.primary) primary = mark;
    at = textParts();
  }
  if (!multi.touched && CSS.highlights) {
    const ranges = multi.ranges.filter((r) => r.a !== r.h).map((r) => {
      const range = new Range();
      range.setStart(...at(from(r)));
      range.setEnd(...at(to(r)));
      return range;
    });
    CSS.highlights.set('multi', new Highlight(...ranges));
  }
  $('bracehint').textContent = `${multi.ranges.length}곳 선택 · Esc 로 끝내기`;
  if (primary) Object.assign(proxy.style, { left: primary.offsetLeft + 'px', top: primary.offsetTop + 'px' }); // 한글 후보창 위치
}

function redraw() {
  paintCode();
  decorate();
}

function enter(ranges, primary) {
  multi = { path: openPath, original: $('editor').value, base: $('editor').value, shown: $('editor').value, ranges, primary, touched: false, pieces: null };
  proxy.value = '';
}

// 끝내면서 바꾼 것을 한 번에 편집칸에 넣는다. Ctrl+Z 한 번으로 되돌릴 수 있다
function leave() {
  if (!multi) return;
  const m = multi;
  const final = m.touched ? compose().text : m.base;
  const caret = (m.touched ? compose().carets : m.ranges.map((r) => r.h))[m.primary];
  multi = null;
  proxy.value = '';
  CSS.highlights?.delete('multi');
  const box = $('editor');
  // 그 사이 다른 파일을 열었거나 디스크에서 다시 읽었으면 건드리지 않는다
  if (openPath !== m.path || box.value !== m.shown) return;
  const scroll = [$('code').scrollTop, $('code').scrollLeft];
  box.value = m.original;
  box.focus({ preventScroll: true });
  if (final !== m.original) {
    let head = 0, tail = 0;
    while (head < m.original.length && head < final.length && m.original[head] === final[head]) head++;
    while (tail < m.original.length - head && tail < final.length - head && m.original[m.original.length - 1 - tail] === final[final.length - 1 - tail]) tail++;
    box.setSelectionRange(head, m.original.length - tail);
    const next = final.slice(head, final.length - tail);
    document.execCommand(next ? 'insertText' : 'delete', false, next);
    if (box.value !== final) box.value = final;
  }
  box.setSelectionRange(caret, caret);
  edited();
  [$('code').scrollTop, $('code').scrollLeft] = scroll;
}

// 지우기: 고른 글이 있으면 그것을, 없으면 커서 앞(-1)·뒤(1) 글자를. 줄은 합치지 않는다
function erase(step) {
  commit();
  if (multi.ranges.every((r) => r.a === r.h)) {
    for (const r of multi.ranges) {
      const next = step < 0 ? multi.base[r.h - 1] : multi.base[r.h];
      if (next !== undefined && next !== '\n') r.a = r.h + step;
    }
  }
  apply(multi.ranges.map(() => ''));
  commit();
  redraw();
}

function move(key, extend) {
  commit();
  for (const r of multi.ranges) {
    const start = multi.base.lastIndexOf('\n', r.h - 1) + 1;
    const found = multi.base.indexOf('\n', r.h);
    const end = found < 0 ? multi.base.length : found;
    if (!extend && r.a !== r.h && (key === 'ArrowLeft' || key === 'ArrowRight')) r.h = key === 'ArrowLeft' ? from(r) : to(r);
    else r.h = key === 'Home' ? (r.h ? start : 0) : key === 'End' ? end : Math.max(start, Math.min(end, r.h + (key === 'ArrowLeft' ? -1 : 1)));
    if (!extend) r.a = r.h;
  }
  redraw();
}

proxy.addEventListener('input', () => multi && apply());
proxy.addEventListener('keydown', (e) => {
  if (!multi) return;
  e.stopPropagation(); // Ctrl+C 중지 같은 화면 단축키와 섞이지 않게
  if (e.isComposing) return;
  const key = e.ctrlKey || e.metaKey ? e.code : '';
  if (key === 'KeyS') { e.preventDefault(); leave(); return saveFile(false); }
  if (key === 'KeyZ') { e.preventDefault(); leave(); return document.execCommand('undo'); }
  if (key === 'KeyA') { e.preventDefault(); leave(); return $('editor').select(); }
  if (key) return;
  if (e.key === 'Escape' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); leave(); }
  else if ((e.key === 'Backspace' || e.key === 'Delete') && !proxy.value) { e.preventDefault(); erase(e.key === 'Backspace' ? -1 : 1); }
  else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); move(e.key, e.shiftKey); }
  else if (e.key === 'Tab') {
    e.preventDefault();
    const unit = /^\t/m.test(multi.base) ? '\t' : /^ {2}(?! )/m.test(multi.base) ? '  ' : '    ';
    proxy.setRangeText(unit, proxy.selectionStart, proxy.selectionEnd, 'end');
    apply();
  }
});

function copy(e) {
  if (!multi || multi.touched || multi.ranges.every((r) => r.a === r.h)) return false;
  e.preventDefault();
  e.clipboardData.setData('text/plain', multi.ranges.map((r) => multi.base.slice(from(r), to(r))).join('\n'));
  return true;
}
proxy.addEventListener('copy', copy);
proxy.addEventListener('cut', (e) => { if (copy(e)) erase(-1); });
// 복사한 줄 수가 커서 수와 같으면 한 줄씩 나눠 넣는다
proxy.addEventListener('paste', (e) => {
  if (!multi) return;
  const lines = e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  if (lines.length < 2 || lines.length !== multi.ranges.length) return;
  e.preventDefault();
  commit();
  apply(lines);
  commit();
  redraw();
});
// 다른 곳을 누르면 끝낸다. 다른 프로그램으로 잠깐 간 것은 그대로 둔다
proxy.addEventListener('blur', () => {
  if (!multi || !document.hasFocus()) return;
  setTimeout(() => {
    if (!multi || document.activeElement === proxy) return;
    const next = document.activeElement;
    leave();
    if (next && next !== document.body) next.focus();
  });
});

// 화면의 점에서 가장 가까운 글자 위치. x, y 는 코드 영역 왼쪽 위에서 잰 값
function offsetAt(x, y, lines, at) {
  const box = $('source').getBoundingClientRect();
  const scale = box.width / $('source').offsetWidth || 1;
  const row = Math.max(0, Math.min(lines.length - 1, Math.floor((y / scale - 10) / 22)));
  const range = new Range();
  const left = (offset) => {
    range.setStart(...at(offset));
    range.collapse(true);
    return range.getBoundingClientRect().left - box.left;
  };
  let low = lines[row].start, high = lines[row].start + lines[row].length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((left(mid) + left(mid + 1)) / 2 < x) low = mid + 1;
    else high = mid;
  }
  return { row, offset: low };
}

$('editor').addEventListener('mousedown', (e) => {
  if (multi) leave(); // 눌러서 커서를 옮기기 전에 먼저 끝낸다
  if (e.button !== 1 || $('editor').readOnly) return;
  e.preventDefault(); // 휠 버튼의 자동 스크롤을 막는다
  const point = (ev) => {
    const box = $('source').getBoundingClientRect();
    return [ev.clientX - box.left, ev.clientY - box.top];
  };
  let start = 0;
  const lines = $('editor').value.split('\n').map((line) => {
    const item = { start, length: line.length };
    start += line.length + 1;
    return item;
  });
  const origin = point(e);
  let frame = 0;
  const select = (ev) => {
    const now = point(ev);
    paintCode();
    const at = textParts();
    const first = offsetAt(origin[0], origin[1], lines, at), last = offsetAt(now[0], now[1], lines, at);
    const ranges = [];
    for (let row = Math.min(first.row, last.row); row <= Math.max(first.row, last.row); row++) {
      const y = (10 + row * 22 + 11) * ($('source').getBoundingClientRect().width / $('source').offsetWidth || 1);
      ranges.push({ a: offsetAt(origin[0], y, lines, at).offset, h: offsetAt(now[0], y, lines, at).offset });
    }
    enter(ranges, last.row < first.row ? 0 : ranges.length - 1);
    decorate();
  };
  const drag = (ev) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => select(ev));
  };
  const drop = (ev) => {
    removeEventListener('mousemove', drag);
    removeEventListener('mouseup', drop);
    cancelAnimationFrame(frame);
    select(ev);
    $('editor').setSelectionRange(0, 0);
    proxy.focus({ preventScroll: true });
  };
  addEventListener('mousemove', drag);
  addEventListener('mouseup', drop);
});

// Ctrl+Alt+Shift+J: 고른 글(없으면 커서가 있는 낱말)과 같은 곳을 모두 고른다
document.addEventListener('keydown', (e) => {
  const box = $('editor');
  if (!(e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyJ') || document.activeElement !== box || box.readOnly) return;
  e.preventDefault();
  const text = box.value;
  let { selectionStart: start, selectionEnd: end } = box;
  if (start === end) {
    while (start > 0 && /[\p{L}\p{N}_$]/u.test(text[start - 1])) start--;
    while (end < text.length && /[\p{L}\p{N}_$]/u.test(text[end])) end++;
  }
  const word = text.slice(start, end);
  if (!word) return;
  const ranges = [];
  for (let at = text.indexOf(word); at >= 0 && ranges.length < 1000; at = text.indexOf(word, at + word.length)) ranges.push({ a: at, h: at + word.length });
  enter(ranges, Math.max(0, ranges.findIndex((r) => r.h >= end)));
  redraw();
  proxy.focus({ preventScroll: true });
});
