// 퍼블리싱 자동화: Figma 에서 고른 화면 읽기 → 개발 서버 실행 → 결과 화면 캡처 → 진행 상태
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { DEVIN, teamPrefix } = require('./config');
const { workspaceOf } = require('./workspaces');
const { state } = require('./state');

const STORE = path.join(process.env.LOCALAPPDATA || os.homedir(), 'devin-ui', 'publish');
const FIGMA = 'http://127.0.0.1:3845/mcp'; // Figma 데스크톱 앱의 Dev Mode MCP
const PUBLISH_SKILL = 'figma-vue-publishing';
const DEFAULT_URL = 'http://localhost:8080';
const idOf = (ws) => crypto.createHash('sha1').update(String(ws).toLowerCase()).digest('hex').slice(0, 12);
const dirOf = (ws) => { const dir = path.join(STORE, idOf(ws)); fs.mkdirSync(dir, { recursive: true }); return dir; };
// 워크스페이스가 .code-workspace 파일이거나 폴더가 여러 개여도, 명령은 첫 폴더에서 실행한다
const cwdOf = (ws) => { try { const dir = workspaceOf(ws).folders[0]; if (dir && fs.existsSync(dir)) return dir; } catch { /* 아래 기본값 */ } return os.homedir(); };
const run = (file, args, options = {}) => new Promise((resolve) => execFile(file, args, { maxBuffer: 8e6, windowsHide: true, ...options }, (error, out = '') => resolve({ error, out: String(out) })));

// ───────────── Figma MCP (streamable HTTP) ─────────────
async function figmaCall(tool, args = {}) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const post = async (body, extra = {}) => {
    const res = await fetch(FIGMA, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const line = text.split(/\r?\n/).find((l) => l.startsWith('data:'));
    let data = {};
    try { data = JSON.parse(line ? line.slice(5) : text || '{}'); } catch { /* 본문이 없는 알림 응답 */ }
    return { res, data };
  };
  const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'devin-ui', version: '1' } } });
  const session = init.res.headers.get('mcp-session-id');
  const extra = session ? { 'mcp-session-id': session } : {};
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, extra);
  if (!tool) return init.data;
  const { data } = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: args } }, extra);
  if (data.error) throw new Error(data.error.message || 'Figma 에서 오류가 왔습니다.');
  if (data.result?.isError) throw new Error(data.result.content?.map((c) => c.text).join(' ') || 'Figma 에서 오류가 왔습니다.');
  return data.result;
}

const pngSize = (buf) => (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG' ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null);

// 화면의 연결 표시를 계속 맞추기 위한 가벼운 확인. Figma 는 응답이 오는지만 본다 (MCP 세션을 만들지 않는다)
async function ping(name) {
  let figma = false;
  try { const res = await fetch(FIGMA, { signal: AbortSignal.timeout(3000) }); figma = true; res.body?.cancel().catch(() => {}); } catch { /* 앱이 꺼져 있음 */ }
  return { figma, devin: state.hub?.mcp.get(name) || '' };
}

// ───────────── 스킬·MCP 목록 ─────────────
let skillCache = { at: 0, list: [] };
async function skillList(cwd) {
  if (Date.now() - skillCache.at < 30000 && skillCache.list.length) return skillCache.list;
  const { out } = await run(DEVIN, ['skills', 'list'], { cwd: cwdOf(cwd) });
  // 같은 스킬이 팀 플러그인(team.json 의 prefix), Devin(devin:), 개인(windsurf:) 폴더에 함께 있을 수 있다. 팀 플러그인 것을 우선 쓴다
  const rank = (prefix) => [teamPrefix(), 'devin', 'windsurf', ''].indexOf(prefix);
  const found = new Map();
  for (const [, full, description] of out.matchAll(/^\s*\/(\S+)\s+\[[^\]]*\]\s+\(.*?\)\s+-\s+(.*)$/gm)) {
    const [prefix, name] = full.includes(':') ? full.split(/:(.+)/) : ['', full];
    if (!found.has(name) || rank(prefix) < rank(found.get(name).prefix)) found.set(name, { name, full, prefix, description });
  }
  const list = [...found.values()];
  if (list.length) skillCache = { at: Date.now(), list };
  return list;
}

// Vue 버전을 고르면 그 버전의 화면 연계용 스킬(api, 공통 컴포넌트, 검증, 날짜 선택 등)을 함께 쓴다
const related = (list, version) => list.filter((s) => s.name.startsWith(`vue${version}-`));

async function status(ws) {
  const out = { figma: { running: false, tools: [], configured: null }, skills: { main: false, vue2: [], vue3: [] }, config: readConfig(ws) };
  try {
    const init = await figmaCall();
    out.figma.running = Boolean(init.result);
  } catch { /* 앱이 꺼져 있거나 Dev Mode 서버가 꺼져 있음 */ }
  const mcp = await run(DEVIN, ['mcp', 'list'], { cwd: cwdOf(ws) });
  out.figma.configured = (mcp.out.match(/^\s*[•✗]\s+(\S*figma\S*)/im) || [])[1] || null;
  const list = await skillList(ws);
  if (!list.length) out.skills.error = '스킬 목록을 읽지 못했습니다. (devin skills list 실행 실패)';
  if (mcp.error) out.figma.error = 'MCP 목록을 읽지 못했습니다. (devin mcp list 실행 실패)';
  out.skills.main = list.some((s) => s.name === PUBLISH_SKILL);
  out.skills.vue2 = related(list, 2).map((s) => s.name).sort();
  out.skills.vue3 = related(list, 3).map((s) => s.name).sort();
  return out;
}

// ───────────── 프로젝트별 설정 ─────────────
function readConfig(ws) {
  try { return JSON.parse(fs.readFileSync(path.join(dirOf(ws), 'config.json'), 'utf8')); } catch { return { version: '3', url: DEFAULT_URL }; }
}
function saveConfig(ws, input) {
  const config = { version: input.version === '2' ? '2' : '3', url: String(input.url || '').trim().slice(0, 300) || DEFAULT_URL, model: String(input.model || '').slice(0, 100) };
  if (config.url && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(config.url)) throw new Error('확인 주소는 이 PC 의 개발 서버(localhost)만 쓸 수 있습니다.');
  fs.writeFileSync(path.join(dirOf(ws), 'config.json'), JSON.stringify(config));
  return config;
}

// ───────────── Figma 화면 가져오기 ─────────────
async function figmaCapture(ws) {
  // 노드를 주지 않으면 Figma 앱에서 지금 선택한 레이어를 돌려준다. 선택이 없으면 페이지 목록만 온다
  let node;
  try {
    const meta = await figmaCall('get_metadata');
    const text = meta.content?.map((c) => c.text).join('') || '';
    if (/^No nodeId was provided/i.test(text.trim())) throw Object.assign(new Error('none'), { none: true });
    const tag = text.match(/<\w+[^>]*\bid="([^"]+)"[^>]*\bname="([^"]*)"/);
    if (!tag) throw new Error('선택한 레이어의 정보를 읽지 못했습니다.');
    node = { id: tag[1], name: tag[2] };
  } catch (error) {
    if (error.none) throw new Error('Figma 에서 선택된 레이어가 없습니다. Figma 앱에서 가져올 화면(프레임)을 클릭해서 선택한 뒤 다시 눌러 주세요.');
    throw new Error(`Figma 에서 선택한 레이어를 읽지 못했습니다. Figma 앱이 켜져 있고 Dev Mode 의 MCP 서버가 켜져 있는지 확인해 주세요. (${error.message})`);
  }
  let shot;
  try {
    shot = await figmaCall('get_screenshot', { nodeId: node.id });
  } catch (error) {
    throw new Error(`Figma 화면 이미지를 가져오지 못했습니다. (${error.message})`);
  }
  const image = shot.content?.find((c) => c.type === 'image');
  if (!image) throw new Error('선택한 레이어의 이미지를 받지 못했습니다. 프레임이나 컴포넌트를 선택해 주세요.');
  const buf = Buffer.from(image.data, 'base64');
  const version = Date.now();
  fs.writeFileSync(path.join(dirOf(ws), 'figma.png'), buf);
  return { ...node, version, size: pngSize(buf) };
}

// ───────────── 개발 서버 (항상 켜져 있다고 보고 확인만 한다) ─────────────
const alive = async (url) => { try { return (await fetch(url, { signal: AbortSignal.timeout(2500) })).status < 500; } catch { return false; } };

async function devCheck(ws) {
  const { url } = readConfig(ws);
  if (!(await alive(url))) throw new Error(`개발 서버(${url})에 연결할 수 없습니다. 서버가 켜져 있는지, 주소가 맞는지 확인해 주세요.`);
  return { running: true };
}

// ───────────── 결과 화면 캡처 (헤드리스 브라우저) ─────────────
function findBrowser() {
  const base = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rel = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'];
  for (const r of rel) for (const b of base) { const f = path.join(b, r); if (fs.existsSync(f)) return f; }
  return null;
}

// Figma 화면(프레임)의 실제 크기. get_screenshot 이 주는 그림은 긴 쪽 1024px 로 줄인 것이라 크기로 쓰면 안 된다
async function frameWidth(nodeId) {
  try {
    const meta = await figmaCall('get_metadata', { nodeId });
    const tag = (meta.content?.map((c) => c.text).join('') || '').match(/<[a-z][\w-]* [^>]*>/i)?.[0] || '';
    return Number(/\swidth="([\d.]+)"/.exec(tag)?.[1]) || 0;
  } catch { return 0; }
}

// 창 높이에서 잘리지 않게 페이지를 끝까지 찍는다. 브라우저를 띄워 직접 조작한다 (Node 22 부터 있는 WebSocket 사용)
async function fullShot(browser, profile, target, width, file) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const closed = new Promise((resolve) => { proc.on('exit', resolve); proc.on('error', resolve); });
  let ws;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let port = '';
    for (let i = 0; i < 100 && !port; i++) {
      await wait(150);
      try { port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim(); } catch { /* 아직 켜지는 중 */ }
    }
    if (!port) throw new Error('캡처용 브라우저를 켜지 못했습니다.');
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('캡처용 브라우저에 연결하지 못했습니다.')); });
    let id = 0, loaded;
    const waiting = new Map();
    const onLoad = new Promise((resolve) => { loaded = resolve; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) waiting.get(d.id)?.(d); else if (d.method === 'Page.loadEventFired') loaded(); };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const n = ++id;
      const timer = setTimeout(() => reject(new Error('화면을 캡처하지 못했습니다. (응답 없음)')), 30000);
      waiting.set(n, (d) => { clearTimeout(timer); waiting.delete(n); if (d.error) reject(new Error(d.error.message)); else resolve(d.result); });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1080, deviceScaleFactor: 1, mobile: false });
    const nav = await send('Page.navigate', { url: target });
    if (nav.errorText) throw new Error('화면을 열지 못했습니다. 개발 서버 주소를 확인해 주세요.');
    await Promise.race([onLoad, wait(20000)]);
    await wait(2500); // 화면이 데이터를 받아 그릴 시간
    // 스크롤해야 나타나는 그림도 찍히게 한 번 끝까지 훑는다
    await send('Runtime.evaluate', { awaitPromise: true, expression: '(async()=>{const w=()=>new Promise(r=>setTimeout(r,80));for(let y=0;y<Math.min(document.documentElement.scrollHeight,16000);y+=800){scrollTo(0,y);await w()}scrollTo(0,0);await w();await w()})()' });
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const height = Math.min(Math.ceil(cssContentSize.height), 16000);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    // 나중에 '표시한 곳이 어느 요소인지' 알려 줄 수 있게 위치와 class 를 남긴다
    const dom = await send('Runtime.evaluate', { returnByValue: true, expression: `(()=>{const at=new Map(),out=[];for(const e of document.querySelectorAll('body *')){if(out.length>=4000)break;const r=e.getBoundingClientRect();if(r.width<3||r.height<3)continue;let p=e.parentElement;while(p&&!at.has(p))p=p.parentElement;const cls=typeof e.className==='string'?e.className.trim():'';const text=e.children.length?'':(e.textContent||'').trim().slice(0,30);at.set(e,out.length);out.push({x:Math.round(r.x+scrollX),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height),p:p?at.get(p):-1,tag:e.tagName.toLowerCase(),cls,text})}return out})()` });
    fs.writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify(dom.result?.value || []));
  } finally {
    ws?.close();
    proc.kill();
    await Promise.race([closed, wait(5000)]);
  }
}

async function resultCapture(ws, { route = '', node }) {
  const config = readConfig(ws);
  if (!config.url) throw new Error('확인 주소를 먼저 입력해 주세요.');
  const browser = findBrowser();
  if (!browser) throw new Error('캡처에 쓸 Edge 또는 Chrome 을 찾지 못했습니다.');
  if (typeof WebSocket !== 'function') throw new Error('화면 캡처에는 Node 22 이상이 필요합니다.');
  const width = Math.min(Math.max(Math.round((node && await frameWidth(String(node))) || 1920), 320), 3840);
  const target = new URL(String(route).replace(/^\/*/, '/') || '/', config.url).href;
  if (new URL(target).origin !== new URL(config.url).origin) throw new Error('확인 주소와 다른 곳은 캡처하지 않습니다.');
  const file = path.join(dirOf(ws), 'result.png');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devinui-shot-'));
  try {
    fs.rmSync(file, { force: true });
    fs.rmSync(file.replace(/\.png$/, '.json'), { force: true });
    await fullShot(browser, profile, target, width, file);
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 임시 폴더는 남아도 된다 */ }
  }
  if (!fs.existsSync(file)) throw new Error('화면을 캡처하지 못했습니다. 주소가 열리는지 확인해 주세요.');
  return { version: Date.now(), size: pngSize(fs.readFileSync(file)) };
}

const readJson = (ws, name) => { try { return JSON.parse(fs.readFileSync(path.join(dirOf(ws), name), 'utf8')); } catch { return null; } };
const elements = (ws) => readJson(ws, 'result.json');
const readLast = (ws) => readJson(ws, 'last.json') || {};
const saveLast = (ws, last) => fs.writeFileSync(path.join(dirOf(ws), 'last.json'), JSON.stringify(last));
// 선택했던 화면의 레이어 구조 (XML)
const layerXml = async (nodeId) => (await figmaCall('get_metadata', { nodeId: String(nodeId) })).content?.map((c) => c.text).join('') || '';

function image(ws, name) {
  if (!['figma', 'result'].includes(name)) return null;
  const file = path.join(dirOf(ws), `${name}.png`);
  return fs.existsSync(file) ? file : null;
}

// ───────────── AI 에게 보낼 요청 ─────────────
function buildPrompt({ version, node, description, route, skills }) {
  const v = version === '2' ? '2' : '3';
  const full = (name) => `/${(skills || []).find((s) => s.name === name)?.full || name}`;
  const mates = (skills || []).filter((s) => s.name.startsWith(`vue${v}-`)).map((s) => s.name);
  return [
    `${full(PUBLISH_SKILL)} 스킬을 사용해서 Figma 화면을 퍼블리싱해 줘.`,
    '',
    `- 프로젝트 Vue 버전: Vue ${v}`,
    mates.length ? `- 화면 연계(API 호출, 공통 컴포넌트, 검증, 날짜 입력 등)가 필요하면 다음 스킬의 규칙을 따라 줘: ${mates.map(full).join(', ')}` : '',
    node?.id ? `- Figma 노드: ${node.id}${node.name ? ` (${node.name})` : ''} — Figma MCP 로 이 노드를 읽어서 작업해 줘. 선택이 바뀌었을 수 있으니 다른 노드를 읽지 마.` : '- Figma 에서 지금 선택한 레이어를 Figma MCP 로 읽어서 작업해 줘.',
    route ? `- 결과를 확인할 화면 경로: ${route}` : '',
    '',
    '[요청 사항]',
    String(description || '').trim() || '(추가 설명 없음. Figma 와 똑같이 만들어 줘)',
    '',
    'Figma MCP 호출이 연결 오류로 두 번 실패하면 계속 재시도하지 말고, 멈추고 알려 줘.',
    '끝나면 바꾼 파일과 결과 화면의 경로를 짧게 알려 줘.',
  ].filter((l) => l !== '').join('\n');
}

module.exports = { elements, readLast, saveLast, layerXml, ping, status, saveConfig, readConfig, figmaCapture, devCheck, resultCapture, image, buildPrompt, skillList, PUBLISH_SKILL };
