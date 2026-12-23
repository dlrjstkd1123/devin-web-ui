// 코드 보기에서 Ctrl+F 로 찾기: 모두 칠하고, 지금 것으로 스크롤한다
// 글자는 #source 에 색칠해 둔 조각들이라, 글자 위치를 Range 로 바꿔 CSS Highlight 로 칠한다
const codeFind = { hits: [], cur: -1, query: '' };

function findParts() {
  const parts = [];
  const walk = document.createTreeWalker($('source'), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(), start = 0; node; start += node.length, node = walk.nextNode()) parts.push({ node, start });
  return parts;
}

function findRange(parts, from, to) {
  const at = (i) => {
    let low = 0, high = parts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (parts[mid].start <= i) low = mid; else high = mid - 1; }
    return parts[low];
  };
  const a = at(from), b = at(Math.max(from, to - 1));
  const r = new Range();
  r.setStart(a.node, from - a.start);
  r.setEnd(b.node, Math.min(b.node.length, to - b.start));
  return r;
}

// 찾을 글자 위치를 모으고(대소문자 무시), 모두 칠한다. keep: 지금 보던 번호를 유지
function refreshFind(keep) {
  CSS.highlights?.delete('find');
  CSS.highlights?.delete('find-cur');
  const q = $('cfq').value;
  codeFind.query = q;
  codeFind.hits = [];
  if (!$('codefind').hidden && q && !$('viewer').hidden) {
    const text = $('editor').value.toLowerCase(), needle = q.toLowerCase();
    for (let i = text.indexOf(needle); i >= 0 && codeFind.hits.length < 5000; i = text.indexOf(needle, i + needle.length)) codeFind.hits.push(i);
  }
  if (!keep || codeFind.cur >= codeFind.hits.length) {
    const caret = $('editor').selectionStart;
    codeFind.cur = codeFind.hits.findIndex((i) => i >= caret);
    if (codeFind.cur < 0) codeFind.cur = codeFind.hits.length ? 0 : -1;
  }
  paintFind(false);
}

function paintFind(scrollTo) {
  const { hits, cur, query } = codeFind;
  $('cfn').textContent = !query ? '' : hits.length ? `${cur + 1} / ${hits.length}${hits.length >= 5000 ? '+' : ''}` : '결과 없음';
  $('codefind').classList.toggle('none', Boolean(query) && !hits.length);
  if (!CSS.highlights || !hits.length) return;
  const parts = findParts();
  if (!parts.length) return;
  const len = query.length;
  CSS.highlights.set('find', new Highlight(...hits.map((i) => findRange(parts, i, i + len))));
  const now = findRange(parts, hits[cur], hits[cur] + len);
  CSS.highlights.set('find-cur', new Highlight(now));
  if (scrollTo) revealHit(hits[cur], now);
}

// 지금 찾은 곳이 화면 가운데쯤 오게 스크롤
function revealHit(index, range) {
  const box = $('code');
  const line = $('editor').value.slice(0, index).split('\n').length - 1;
  const top = 10 + line * ($('source').firstElementChild?.offsetHeight || 22); // 줄 높이는 화면에서 잰다
  // 위쪽은 찾기 바에 가려지는 만큼 더 띄운다
  if (top < box.scrollTop + 60 || top > box.scrollTop + box.clientHeight - 60) box.scrollTop = Math.max(0, top - box.clientHeight / 3);
  requestAnimationFrame(() => {
    const r = range.getBoundingClientRect(), view = box.getBoundingClientRect();
    const gutter = $('numbers').offsetWidth + 20;
    if (r.right > view.right - 30) box.scrollLeft += r.right - view.right + view.width / 3;
    else if (r.left < view.left + gutter) box.scrollLeft = Math.max(0, box.scrollLeft - (view.left + gutter - r.left) - view.width / 3);
  });
}

function stepFind(dir) {
  if (!codeFind.hits.length) return;
  codeFind.cur = (codeFind.cur + dir + codeFind.hits.length) % codeFind.hits.length;
  const i = codeFind.hits[codeFind.cur];
  $('editor').setSelectionRange(i, i + codeFind.query.length); // 닫으면 그 자리에서 바로 고칠 수 있게
  paintFind(true);
}

function openFind() {
  const box = $('editor');
  const picked = box.value.slice(box.selectionStart, box.selectionEnd);
  if (picked && !picked.includes('\n') && picked.length < 200) $('cfq').value = picked;
  $('codefind').hidden = false;
  $('cfq').focus();
  $('cfq').select();
  refreshFind(false);
  if (codeFind.hits.length) stepFind(0);
}

function closeFind(back) {
  $('codefind').hidden = true;
  refreshFind(false);
  if (back) $('editor').focus();
}

document.addEventListener('keydown', (e) => {
  const isFind = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyF'; // code: 한글 입력 상태에서도 잡힌다
  if (isFind && !$('viewer').hidden && !$('code').hidden) {
    const other = e.target.closest?.('input, textarea');
    if (other && other.id !== 'editor' && other.id !== 'cfq') return;
    e.preventDefault();
    openFind();
  } else if (e.key === 'F3' && !$('codefind').hidden) {
    e.preventDefault();
    stepFind(e.shiftKey ? -1 : 1);
  }
});
$('cfq').addEventListener('input', () => { refreshFind(false); if (codeFind.hits.length) stepFind(0); });
$('cfq').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); stepFind(e.key === 'ArrowDown' ? 1 : -1); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(true); }
});
$('cfprev').onclick = () => stepFind(-1);
$('cfnext').onclick = () => stepFind(1);
$('cfclose').onclick = () => closeFind(true);
