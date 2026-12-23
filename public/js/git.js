// git 변경 표시: 파일 트리 색, 줄 번호 옆 막대, 마지막 커밋과 비교. 보기만 한다
let gitFiles = new Map(); // 소문자 경로 -> { path, kind }
let gitBranches = [];
let gitListOpen = false;
let head = { path: '', text: null }; // 열어 둔 파일의 마지막 커밋 내용
let showingDiff = false;

const GIT_KIND = { M: '수정', A: '추가', U: '새 파일(추가 안 함)', D: '삭제' };
// git 이 알려 준 것에, 이 화면에서 고치고 아직 저장하지 않은 파일을 더한다
function changedFiles() {
  const files = new Map(gitFiles);
  for (const path of drafts.keys()) {
    const key = path.toLowerCase();
    const repo = gitBranches.filter((b) => key.startsWith(b.id.toLowerCase() + '\\')).sort((a, b) => b.id.length - a.id.length)[0];
    if (repo && !files.has(key)) files.set(key, { path, kind: 'M', repo: repo.id, dir: path.slice(repo.id.length + 1).split('\\').slice(0, -1).join('\\') });
  }
  return files;
}

const gitClass = (entry) => {
  const files = changedFiles();
  const own = files.get(entry.path.toLowerCase());
  if (own) return ' g-' + own.kind;
  if (!entry.dir) return '';
  const inside = entry.path.toLowerCase();
  return [...files.keys()].some((p) => p.startsWith(inside) && /^[\\/]/.test(p.slice(inside.length))) ? ' g-M' : '';
};

const repoFiles = (repo) => {
  const files = [...changedFiles().values()].filter((f) => f.repo === repo.id);
  return { changes: files.filter((f) => f.kind !== 'U'), unversioned: files.filter((f) => f.kind === 'U') };
};
const gitOrder = () => gitBranches.flatMap((repo) => Object.values(repoFiles(repo)).flat());

// 파일의 비교 화면을 연다. 화살표로 옮겨 다니며 연 탭은 지나가면 닫아서 탭이 쌓이지 않게 한다
let steppedTab = '';
async function showDiffFile(path, stepped) {
  const list = openFiles();
  const wasOpen = list.includes(path);
  if (stepped && steppedTab && steppedTab === openPath && !drafts.has(steppedTab)) list.splice(list.indexOf(steppedTab), 1);
  await pickFile(path);
  steppedTab = stepped && !wasOpen ? path : '';
  await loadHead();
  toggleDiff(true);
}

// 지금 파일의 위(-1)·아래(1) 파일로. 글자 파일이 아니면 건너뛴다
let stepping = false;
async function stepFile(step) {
  if (stepping) return;
  stepping = true;
  try {
    const order = gitOrder();
    for (let i = order.findIndex((f) => f.path === openPath) + step; i >= 0 && i < order.length; i += step) {
      await showDiffFile(order[i].path, true);
      if (openPath !== order[i].path) return; // 그 사이 다른 파일을 눌렀다
      if (head.text === null || (!opened.readable && order[i].kind !== 'D')) continue;
      if (step < 0) sideView.last();
      else sideView.first();
      return;
    }
    toast(step > 0 ? '마지막 변경입니다' : '첫 번째 변경입니다', 'warning');
  } finally {
    stepping = false;
  }
}

// 변경 탭: 저장소(폴더)마다 따로 바뀐 파일 목록. IntelliJ 의 Commit 창처럼 나눈다
function renderGit() {
  const count = changedFiles().size;
  $('gitcount').textContent = count ? ' ' + count : '';
  if ($('gitpanel').hidden) return;
  const rows = gitSummary();
  $('gitpanel').replaceChildren(...(rows.length ? rows : [el('small', 'node', gitLoaded() ? 'git 저장소가 없습니다' : '변경 내용을 읽는 중…')]));
}
const closedGroups = new Set();
function gitSummary() {
  const rows = [];
  const fold = (id, label, cls) => {
    const open = !closedGroups.has(id);
    const node = el('button', 'node ' + cls);
    node.type = 'button';
    node.append(el('i', '', open ? '▾' : '▸'), ...label);
    node.onclick = () => { closedGroups[open ? 'add' : 'delete'](id); renderGit(); };
    rows.push(node);
    return open;
  };
  for (const repo of gitBranches) {
    const { changes, unversioned } = repoFiles(repo);
    const files = [...changes, ...unversioned];
    if (!fold(repo.id, [repo.name, el('small', '', ` ⎇ ${repo.branch} · ${files.length}`)], 'gitrepo')) continue;
    for (const [key, title, list] of [['c', 'Changes', changes], ['u', 'Unversioned Files', unversioned]]) {
      if (!list.length || !fold(repo.id + key, [title, el('small', '', ` ${list.length} files`)], 'gitgroup')) continue;
      for (const file of list.slice(0, 300)) {
        const name = file.path.split(/[\\/]/).at(-1);
        const row = el('button', 'node gitrow g-' + file.kind + (file.path === openPath ? ' open' : ''));
        row.type = 'button';
        row.title = `${GIT_KIND[file.kind]} · ${file.path}`;
        row.append(fileIcon(name), name + (drafts.has(file.path) ? ' ✎' : ''), el('small', '', file.dir));
        row.onclick = () => showDiffFile(file.path);
        rows.push(row);
      }
    }
    if (!files.length) rows.push(el('small', 'node gitrow', '바뀐 파일이 없습니다'));
  }
  return rows;
}

// 지금 내용과 마지막 커밋을 비교해 줄 번호 옆에 막대를 그린다
function paintGutter() {
  const numbers = $('numbers');
  for (const mark of numbers.querySelectorAll('.gmark')) mark.remove();
  const known = head.path === openPath && head.text !== null;
  const lines = known ? diffLines(head.text, $('editor').value) : [];
  const changed = lines.some((l) => l[0] !== ' ');
  $('gitdiffbtn').hidden = !changed;
  if (showingDiff && !changed) toggleDiff(false);
  if (!changed) return;
  const marks = [];
  let line = 1, removed = 0;
  const flush = () => { if (removed) marks.push(['del', line, 0]); removed = 0; };
  for (const [kind] of lines) {
    if (kind === '-') removed++;
    else if (kind === '+') {
      const type = removed ? 'mod' : marks.at(-1)?.[0] === 'mod' && marks.at(-1)[1] + marks.at(-1)[2] === line ? 'mod' : 'add';
      if (removed) removed--;
      const last = marks.at(-1);
      if (last?.[0] === type && last[1] + last[2] === line) last[2]++;
      else marks.push([type, line, 1]);
      line++;
    } else { flush(); line++; }
  }
  flush();
  for (const [type, from, count] of marks) {
    const mark = el('i', 'gmark ' + type);
    mark.style.top = 10 + (from - 1) * 22 + 'px';
    if (count) mark.style.height = count * 22 + 'px';
    mark.title = '누르면 마지막 커밋과 비교합니다';
    mark.onclick = () => toggleDiff(true);
    numbers.append(mark);
  }
}

// 좌우 비교: 왼쪽은 마지막 커밋, 오른쪽은 지금 내용. IntelliJ 처럼 빈 줄을 끼우지 않고
// 각자 이어 쓴 다음, 바뀐 곳을 가운데 띠로 잇고 스크롤을 맞춘다
const LINE = 22;
function sideDiff(name, oldText, newText, commit) {
  const oldCode = codeLines(name, oldText), newCode = codeLines(name, newText);
  const chunks = []; // { kind, a, b: 시작 줄, n, m: 왼쪽·오른쪽 줄 수 }
  let a = 0, b = 0;
  for (const [mark] of diffLines(oldText, newText)) {
    let chunk = chunks.at(-1);
    if (!chunk || (chunk.kind === '') !== (mark === ' ')) chunks.push((chunk = { kind: mark === ' ' ? '' : 'changed', a, b, n: 0, m: 0 }));
    if (mark !== '+') { chunk.n++; a++; }
    if (mark !== '-') { chunk.m++; b++; }
  }
  let total = 0;
  for (const c of chunks) {
    if (c.kind) c.kind = !c.n ? 'add' : !c.m ? 'del' : 'mod';
    c.at = total; // 스크롤 위치에서 이 덩어리가 시작하는 곳
    c.h = Math.max(c.n, c.m) * LINE;
    total += c.h;
  }
  const changes = chunks.filter((c) => c.kind);

  // 한쪽 열. 줄이 없는 쪽에는 끼워 넣는 자리를 가는 선으로 표시한다
  const column = (cls, key, count, total_, fill) => {
    const box = el('div', cls);
    const inner = el('div');
    const kinds = [];
    for (const c of changes) for (let i = 0; i < c[count]; i++) kinds[c[key] + i] = c.kind;
    for (let i = 0; i < Math.min(total_, 30000); i++) {
      const row = el('div', 'dl' + (kinds[i] ? ' k-' + kinds[i] : ''));
      fill(row, i);
      inner.append(row);
    }
    for (const c of changes) if (!c[count]) {
      const line = el('b', 'at k-' + c.kind);
      line.style.top = c[key] * LINE + 'px';
      inner.append(line);
    }
    box.append(inner);
    return box;
  };
  const code = (cls, key, count, lines, length) => column(cls, key, count, length, (row, i) => row.append(...(lines[i] || [])));
  const nos = (key, count, length) => column('sidenos', key, count, length, (row, i) => (row.textContent = i + 1));
  const left = code('side', 'a', 'n', oldCode, a), leftNos = nos('a', 'n', a);
  const rightNos = nos('b', 'm', b), right = code('side', 'b', 'm', newCode, b);
  const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const links = svg('svg');
  links.classList.add('sidelinks');
  const paths = changes.map((c) => {
    const path = svg('path');
    path.classList.add('k-' + c.kind);
    links.append(path);
    return path;
  });

  // 덩어리마다 » 버튼: 그 부분만 마지막 커밋의 내용으로 되돌린다 (JetBrains 처럼)
  const splitText = (t) => (t ? t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);
  const revertChunk = (c) => {
    const oldLines = splitText(oldText), nowLines = splitText(newText);
    nowLines.splice(c.b, c.m, ...oldLines.slice(c.a, c.a + c.n));
    $('editor').value = nowLines.length ? nowLines.join('\n') + (/\n$/.test(newText) || !newText ? '\n' : '') : '';
    edited();
    toggleDiff(true);
  };
  const gutter = el('div', 'sidebtns');
  const buttons = opened?.editable ? changes.map((c) => {
    const button = el('button');
    const chevrons = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); // 얇은 » (JetBrains 처럼)
    chevrons.setAttribute('viewBox', '0 0 14 12');
    chevrons.innerHTML = '<polyline points="1,1 6,6 1,11"/><polyline points="7.5,1 12.5,6 7.5,11"/>';
    button.append(chevrons);
    button.type = 'button';
    button.title = '이 변경만 마지막 커밋 내용으로 되돌립니다';
    button.onclick = () => revertChunk(c);
    gutter.append(button);
    return button;
  }) : [];
  const body = el('div', 'sidebody');
  body.append(left, leftNos, links, gutter, rightNos, right);
  // 번호 열 폭: » 가 들어갈 자리(34px) + 가장 큰 줄 번호의 자릿수. 1000 줄이 넘어도 겹치지 않는다
  const wide = `calc(34px + ${String(Math.max(a, b, 100)).length}ch)`;
  body.style.gridTemplateColumns = `minmax(0,1fr) ${wide} 40px ${wide} minmax(0,1fr)`;
  const spacer = el('div');
  const wrap = el('div', 'sidewrap');

  // 맨 위에서 세 줄 아래를 기준으로 두 쪽을 맞춘다. 줄이 적은 쪽은 긴 쪽이 지나갈 때까지 멈춘다
  const place = () => {
    const top = $('gitdiff').scrollTop;
    const anchor = Math.min(top, LINE * 3);
    const p = top + anchor; // 기준선이 가리키는 위치
    let c = chunks[0];
    for (const next of chunks) { if (next.at > p) break; c = next; }
    const move = (key, count) => (c ? anchor - (c[key] * LINE + Math.min(p - c.at, c[count] * LINE) + Math.max(0, p - c.at - c.h)) : 0);
    const l = move('a', 'n'), r = move('b', 'm');
    for (const node of [left, leftNos]) node.firstChild.style.translate = `0 ${l}px`;
    for (const node of [right, rightNos]) node.firstChild.style.translate = `0 ${r}px`;
    const w = links.clientWidth;
    changes.forEach((x, i) => {
      const y1 = x.a * LINE + l, y2 = (x.a + x.n) * LINE + l + (x.n ? 0 : 2);
      const z1 = x.b * LINE + r, z2 = (x.b + x.m) * LINE + r + (x.m ? 0 : 2);
      if (buttons[i]) buttons[i].style.top = y1 + (x.n ? 3 : -8) + 'px';
      paths[i].setAttribute('d', `M0 ${y1} C${w / 2} ${y1} ${w / 2} ${z1} ${w} ${z1} L${w} ${z2} C${w / 2} ${z2} ${w / 2} ${y2} 0 ${y2} Z`);
    });
  };

  let at = 0;
  const count = el('small');
  const show = (index) => {
    if (!changes.length) return place();
    at = Math.max(0, Math.min(index, changes.length - 1));
    count.textContent = `${at + 1} / ${changes.length}`;
    $('gitdiff').scrollTop = Math.max(0, changes[at].at - LINE * 3);
    place();
  };
  const arrow = (label, title, step) => {
    const button = el('button', '', label);
    button.type = 'button';
    button.title = title;
    // 이 파일에 더 없으면 위·아래 파일로 넘어간다
    button.onclick = () => (changes[at + step] ? show(at + step) : stepFile(step));
    return button;
  };
  const bar = el('div', 'sidebar');
  const tools = el('span');
  tools.append(arrow('↑', '이전 변경 (처음이면 위 파일)', -1), arrow('↓', '다음 변경 (마지막이면 아래 파일)', 1), count, el('small', '', `파일 ${gitOrder().findIndex((f) => f.path === openPath) + 1}/${gitOrder().length}`), el('small', '', `마지막 커밋 ${commit || ''}`));
  bar.append(tools, el('span', '', '지금 내용'));
  count.textContent = changes.length ? `1 / ${changes.length}` : '0';
  wrap.append(bar, body, spacer);

  // 화면에 붙인 뒤에 높이를 잰다
  const layout = () => {
    const height = $('gitdiff').clientHeight - bar.offsetHeight;
    body.style.height = height + 'px';
    body.style.top = bar.offsetHeight + 'px';
    spacer.style.height = Math.max(0, total - height + LINE * 6) + 'px';
    place();
  };
  return { out: wrap, layout, place, first: () => show(0), last: () => show(changes.length - 1) };
}
let sideView = null;
$('gitdiff').addEventListener('scroll', () => sideView?.place());
window.addEventListener('resize', () => sideView && !$('gitdiff').hidden && sideView.layout());

function toggleDiff(on) {
  if (opened?.image) on = false; // 그림은 글자 비교를 할 수 없다
  showingDiff = on;
  $('gitdiff').hidden = !on;
  $('code').hidden = on || Boolean(opened?.image);
  $('gitdiffbtn').textContent = on ? '코드 보기' : '변경 보기';
  if (!on || head.path !== openPath || head.text === null) return;
  const gone = gitFiles.get(openPath.toLowerCase())?.kind === 'D';
  const view = sideDiff($('viewername').textContent, head.text, gone ? '' : $('editor').value, head.commit);
  const top = $('gitdiff').scrollTop;
  const fresh = $('gitdiff').dataset.path !== openPath;
  $('gitdiff').dataset.path = openPath;
  sideView = view;
  $('gitdiff').replaceChildren(view.out);
  view.layout();
  if (fresh) view.first();
  else { $('gitdiff').scrollTop = top; view.place(); }
}
$('gitdiffbtn').onclick = () => toggleDiff(!showingDiff);

async function loadHead() {
  const target = openPath;
  if (!target) return;
  const data = await readPath('githead', target);
  if (openPath !== target) return;
  if (head.path === target && head.text === (data.text ?? null)) return;
  head = { path: target, text: data.text ?? null, commit: data.commit };
  paintGutter();
  if (showingDiff) toggleDiff(true);
}

let gitKey = '';
const gitLoaded = () => gitKey.startsWith(workspace + '{');
async function loadGit() {
  const ws = workspace;
  if (!ws) return;
  if (!gitLoaded() && gitKey) {
    gitKey = '';
    gitFiles = new Map();
    gitBranches = [];
    renderGit();
  }
  const data = await fetch('/gitstatus?ws=' + encodeURIComponent(ws), { headers: { 'x-devin-ui': '1' } }).then((r) => r.json()).catch(() => null);
  if (!data?.files || ws !== workspace) return;
  const key = ws + JSON.stringify(data);
  if (key === gitKey) return;
  gitKey = key;
  gitFiles = new Map(data.files.map((f) => [f.path.toLowerCase(), f]));
  gitBranches = data.branches;
  renderTree();
}

// 다른 프로그램(IDE 등)에서 파일을 바꿔도 따라간다. 화면이 보일 때만 5초마다 확인한다
let watching = false;
async function watchDisk() {
  if (watching || document.hidden || !workspace) return;
  // 안 보일 때는 워크스페이스가 바뀐 직후 한 번만 읽어 '변경' 탭의 숫자를 맞춘다
  if ($('tree').hidden && $('gitpanel').hidden && $('viewer').hidden && gitKey.startsWith(workspace + '{')) return;
  watching = true;
  try {
    let moved = false;
    for (const dir of $('tree').hidden ? [] : expanded) {
      const next = await readPath('tree', dir);
      if (JSON.stringify(next) !== JSON.stringify(listings.get(dir))) { listings.set(dir, next); moved = true; }
    }
    if (moved) renderTree();
    await loadGit();
    if (openPath && opened?.path === openPath && !drafts.has(openPath)) {
      const data = await readPath('file', openPath);
      if (data.version && data.version !== opened.version) await openFile(openPath);
    }
    await loadHead();
  } finally {
    watching = false;
  }
}
setInterval(watchDisk, 5000);
window.addEventListener('focus', watchDisk);
