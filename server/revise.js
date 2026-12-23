// 퍼블리싱 수정 요청 만들기: 표시한 위치를 화면 요소(CSS class)와 Figma 레이어로 바꿔 AI 에게 알려 준다

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// nodes: [{x, y, w, h, p: 부모 번호(-1 이면 없음)}] 에서 box 에 대부분 들어간 것 중 가장 바깥 것들.
// 하나도 없으면 box 를 품고 있는 가장 작은 것
function pick(nodes, box, limit = 6) {
  const area = (n) => n.w * n.h;
  const inside = new Set();
  nodes.forEach((n, i) => { if (area(n) > 0 && overlap(n, box) / area(n) >= 0.6) inside.add(i); });
  const outer = [...inside].filter((i) => {
    for (let p = nodes[i].p; p >= 0; p = nodes[p].p) if (inside.has(p)) return false;
    return true;
  });
  if (outer.length) return outer.sort((a, b) => area(nodes[b]) - area(nodes[a])).slice(0, limit);
  let best = -1;
  nodes.forEach((n, i) => { if (overlap(n, box) / (box.w * box.h || 1) >= 0.8 && (best < 0 || area(n) < area(nodes[best]))) best = i; });
  return best < 0 ? [] : [best];
}

// get_metadata 의 XML 을 화면(가장 바깥 프레임) 기준 좌표 목록으로 바꾼다
function layerList(xml) {
  const roots = [], stack = [];
  for (const [, close, , attrs, self] of String(xml).matchAll(/<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (close) { stack.pop(); continue; }
    const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const node = { id: a.id, name: a.name || '', x: +a.x || 0, y: +a.y || 0, w: +a.width || 0, h: +a.height || 0, kids: [] };
    (stack.length ? stack.at(-1).kids : roots).push(node);
    if (!self) stack.push(node);
  }
  const root = roots[0];
  if (!root) return null;
  const out = [];
  // origin: 자식 좌표의 기준점. 그룹의 자식은 그룹이 아니라 그 바깥 프레임을 기준으로 적혀 있다
  const walk = (node, at, origin, p) => {
    const index = out.push({ id: node.id, name: node.name, x: at.x, y: at.y, w: node.w, h: node.h, p }) - 1;
    const fits = (k, dx, dy) => k.x >= dx - 1 && k.y >= dy - 1 && k.x + k.w <= dx + node.w + 1 && k.y + k.h <= dy + node.h + 1;
    const group = p >= 0 && node.kids.length > 0 && (/^(group|그룹)\b/i.test(node.name) || (node.kids.every((k) => fits(k, node.x, node.y)) && !node.kids.every((k) => fits(k, 0, 0))));
    const base = group ? origin : at;
    for (const k of node.kids) walk(k, { x: base.x + k.x, y: base.y + k.y }, base, index);
  };
  walk(root, { x: 0, y: 0 }, { x: 0, y: 0 }, -1);
  return { width: root.w, height: root.h, nodes: out };
}

const selector = (e) => e.tag + (e.cls ? '.' + e.cls.split(/\s+/).slice(0, 3).join('.') : '');
// 바깥 요소 두 개까지 붙여야 어느 파일의 어느 부분인지 찾기 쉽다
function elementPath(dom, i) {
  const chain = [selector(dom[i])];
  for (let p = dom[i].p; p >= 0 && chain.length < 3; p = dom[p].p) if (dom[p].cls) chain.unshift(selector(dom[p]));
  return chain.join(' > ') + (dom[i].text ? ` "${dom[i].text}"` : '');
}

const box = (b) => `x=${b.x}, y=${b.y}, 너비=${b.w}, 높이=${b.h}`;

function buildRevision({ route, marks, note, dom, layers }) {
  const images = [];
  const lines = [
    marks.length && !note ? '방금 퍼블리싱한 화면에서 아래에 표시한 곳만 고쳐 줘.' : '방금 퍼블리싱한 화면을 아래 요청대로 고쳐 줘.',
    route ? `- 화면 경로: ${route}` : '',
    marks.length ? '- 첨부 그림의 파란 테두리는 Figma(원하는 모습), 빨간 테두리는 지금 결과 화면이야.' : '',
    '',
  ];
  marks.forEach((m, i) => {
    lines.push(`[${i + 1}] ${m.left ? 'Figma ↔ 결과 화면 세트' : '결과 화면'}`, `요청: ${m.text}`);
    if (m.left && layers) {
      const b = { x: Math.round(m.left.x * layers.width), y: Math.round(m.left.y * layers.height), w: Math.round(m.left.w * layers.width), h: Math.round(m.left.h * layers.height) };
      const found = pick(layers.nodes, b).map((n) => `${layers.nodes[n].id} (${layers.nodes[n].name})`);
      lines.push(`Figma 위치(px): ${box(b)}`);
      if (found.length) lines.push(`Figma 레이어: ${found.join(', ')} — Figma MCP 로 이 레이어를 읽고 똑같이 맞춰 줘.`);
    }
    lines.push(`결과 화면 위치(px): ${box(m.right)}`);
    if (dom) {
      const found = pick(dom, m.right).map((n) => elementPath(dom, n));
      if (found.length) lines.push(`결과 화면의 요소: ${found.join(' | ')}`);
    }
    const attached = [];
    if (m.leftImage) { images.push(m.leftImage); attached.push(`${images.length}번(Figma)`); }
    if (m.rightImage) { images.push(m.rightImage); attached.push(`${images.length}번(결과)`); }
    if (attached.length) lines.push(`첨부 그림: ${attached.join(', ')}`);
    lines.push('');
  });
  if (note) { // 표시 없이 말로 적은 요청
    lines.push('[전체] 화면 전체에 대한 요청', `요청: ${note.text}`);
    const attached = [];
    if (note.figmaImage) { images.push(note.figmaImage); attached.push(`${images.length}번(Figma 전체)`); }
    if (note.resultImage) { images.push(note.resultImage); attached.push(`${images.length}번(결과 화면 전체)`); }
    if (attached.length) lines.push(`첨부 그림: ${attached.join(', ')}`);
    lines.push('');
  }
  lines.push(
    note ? '요청과 상관없는 부분은 바꾸지 마.' : '표시하지 않은 곳은 바꾸지 마.',
    'Figma MCP 호출이 연결 오류로 두 번 실패하면 계속 재시도하지 말고, 멈추고 알려 줘.',
    marks.length ? '끝나면 번호별로 무엇을 바꿨는지 짧게 알려 줘.' : '끝나면 무엇을 바꿨는지 짧게 알려 줘.',
  );
  return { text: lines.filter((l, i) => l !== '' || lines[i - 1] !== '').join('\n'), images };
}

module.exports = { pick, layerList, buildRevision };
