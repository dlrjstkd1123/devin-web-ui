// 버튼·단축키 연결
for (const head of document.querySelectorAll('h2.fold')) {
  head.onclick = () => toggleFold(head.dataset.fold);
  head.onkeydown = (event) => { if (event.key === 'Enter') head.onclick(); };
}
applyFolds();
$('tabfiles').onclick = () => showSide('files');
$('tabtools').onclick = () => showSide('tools');
$('tabgit').onclick = () => showSide('git');
$('viewerclose').onclick = closeFile;
for (const zone of $('drop').children) {
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => {
    e.preventDefault();
    showDrop(false);
    const slot = Number(zone.dataset.slot);
    if (window.dragItem) slot === 0 && !anyPane() ? splitLeft(window.dragItem) : moveTab(window.dragItem, slot);
    window.dragItem = null;
  };
}
$('drop').onclick = () => showDrop(false);
document.addEventListener('dragend', () => main.showDrop(false));
// 경계를 끌어서 칸 크기를 조절한다
for (const [id, axis] of [['vdiv', 'x'], ['hdiv', 'y']]) {
  const bar = $(id);
  bar.onpointerdown = (down) => {
    const box = $('work').getBoundingClientRect();
    bar.setPointerCapture(down.pointerId);
    document.body.classList.add('dragging');
    bar.onpointermove = (e) => {
      const at = axis === 'x' ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height;
      ratio[axis] = Math.min(0.8, Math.max(0.2, at));
      layout();
    };
    bar.onpointerup = () => { bar.onpointermove = null; document.body.classList.remove('dragging'); };
  };
}
$('savefile').onclick = () => saveFile(false);
$('overwrite').onclick = () => saveFile(true);
$('revertfile').onclick = () => { drafts.delete(opened.path); const path = opened.path; opened = null; openFile(path); };
$('editor').oninput = edited;
$('editor').onscroll = () => { $('editor').scrollTop = 0; $('editor').scrollLeft = 0; };
// 들여쓰기: Tab / Shift+Tab, 줄바꿈 때 앞줄의 들여쓰기 유지 (insertText 라서 Ctrl+Z 가 된다)
$('editor').onkeydown = (event) => {
  const box = $('editor');
  if (box.readOnly || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  const { value, selectionStart: start, selectionEnd: end } = box;
  const lineStart = start ? value.lastIndexOf('\n', start - 1) + 1 : 0;
  const unit = /^\t/m.test(value) ? '\t' : /^ {2}(?! )/m.test(value) ? '  ' : '    ';
  if (event.key === 'Enter') {
    event.preventDefault();
    document.execCommand('insertText', false, '\n' + value.slice(lineStart, start).match(/^[ \t]*/)[0]);
  } else if (event.key === 'Tab') {
    event.preventDefault();
    if (!event.shiftKey && !value.slice(start, end).includes('\n')) return document.execCommand('insertText', false, unit);
    const block = value.slice(lineStart, end);
    const next = event.shiftKey ? block.replace(new RegExp('^(\\t| {1,' + unit.length + '})', 'gm'), '') : block.replace(/^/gm, unit);
    box.setSelectionRange(lineStart, end);
    if (next !== block) document.execCommand('insertText', false, next);
    box.setSelectionRange(lineStart, lineStart + next.length);
  }
};
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (!$('viewer').hidden) saveFile(false);
  }
});
window.addEventListener('beforeunload', (e) => { if (drafts.size) e.preventDefault(); });
if (!PANE && ['files', 'git'].includes(localStorage.getItem('side'))) showSide(localStorage.getItem('side'));
$('modelfilter').oninput = renderModels;
$('freeonly').onchange = renderModels;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('picker').hidden = true; });
document.addEventListener('click', (e) => { if (e.target.isConnected && !e.target.closest('#picker, #modelbtn')) $('picker').hidden = true; });
fetch('/models').then((r) => r.json()).then((map) => { prices = map; if (!$('picker').hidden) renderModels(); });
// MCP 안내: 선택창처럼 버튼 바로 아래에 뜬다. 열고 닫기와 바깥 클릭·Esc 는 popover 가 맡는다
$('mcpinfo').onclick = (e) => e.stopPropagation(); // 제목 줄 안에 있어서, 눌러도 목록이 접히지 않게
$('mcpinfo').onkeydown = (e) => e.stopPropagation();
$('mcphelp').addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return;
  const at = $('mcpinfo').getBoundingClientRect();
  $('mcphelp').style.top = `${at.bottom + 8}px`;
  $('mcphelp').style.left = `${Math.max(8, at.left - 8)}px`;
});

// 왼쪽·오른쪽 사이드바 너비: 경계를 끌어서 바꾸고, 두 번 누르면 원래대로.
// 최소 너비는 가장 긴 이름이 잘리거나 다음 줄로 내려가지 않는 너비다.
const root = document.documentElement;
const sides = [['skills', '--side', 'sidew', false, '#skills :not(#tools, #tree, #tree *, #gitpanel, #gitpanel *, #talkpanel, #talkpanel *)'], ['activity', '--acts', 'actw', true, '#activity > h2']];
for (const [panel, name, key, fromRight, labels] of sides) {
  const box = $(panel);
  const grip = el('div', 'sidegrip');
  grip.title = '끌어서 너비 조절 · 두 번 누르면 원래대로';
  document.body.append(grip);
  const apply = (width) => root.style.setProperty(name, Math.round(width) + 'px');
  // 잠깐 좁히고 한 줄로 만들어, 가장 많이 넘친 만큼을 더한다
  const minimum = () => {
    apply(180);
    box.classList.add('measuring');
    let over = 0;
    for (const node of document.querySelectorAll(labels)) {
      if (node.clientWidth && node.textContent.trim()) over = Math.max(over, node.scrollWidth - node.clientWidth);
    }
    box.classList.remove('measuring');
    return Math.min(180 + over, innerWidth * 0.4);
  };
  const place = () => {
    const r = box.getBoundingClientRect();
    grip.hidden = !r.width;
    Object.assign(grip.style, { left: (fromRight ? r.left : r.right) + 'px', top: r.top + 'px', height: r.height + 'px' });
  };
  // 저장해 둔 너비(없으면 원래 너비)를 쓰되 최소 너비보다 좁아지지 않게 한다
  const fit = () => {
    root.style.removeProperty(name);
    const usual = box.offsetWidth;
    if (usual && !document.body.classList.contains('inpane')) {
      const min = minimum();
      apply(Math.min(Math.max(Number(localStorage.getItem(key)) || usual, min), innerWidth * 0.4));
    }
    place();
  };
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(fit, 150); };
  new MutationObserver(later).observe(box, { childList: true, subtree: true });
  addEventListener('resize', later);
  fit();
  grip.onpointerdown = (down) => {
    down.preventDefault();
    const min = minimum();
    grip.setPointerCapture(down.pointerId);
    grip.classList.add('on');
    const move = (x) => { apply(Math.min(Math.max(fromRight ? innerWidth - x : x, min), innerWidth * 0.4)); place(); };
    move(down.clientX);
    grip.onpointermove = (e) => move(e.clientX);
    grip.onpointerup = grip.onpointercancel = () => {
      grip.onpointermove = null;
      grip.classList.remove('on');
      localStorage.setItem(key, box.offsetWidth);
    };
  };
  grip.ondblclick = () => { localStorage.removeItem(key); fit(); };
}
