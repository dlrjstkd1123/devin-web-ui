// HTTP: 화면 파일, 조회, 이벤트 스트림, 요청
const http = require('http');
const fs = require('fs');
const path = require('path');
const { PUBLIC, IDE_MODULES, PORT } = require('./config');
const { state, sessions, clients } = require('./state');
const { send, summary } = require('./events');
const { readPlanUsage, readPrices } = require('./account');
const { replay } = require('./sessions');
const { overview } = require('./overview');
const { insideWorkspace, editable, listFolder, readText } = require('./files');
const { actions } = require('./actions');
const { watchTerminal } = require('./terminal');

// 터미널 화면은 Devin IDE 에 들어 있는 xterm.js 를 그대로 내보낸다
const VENDOR = { '/vendor/xterm.js': '@xterm/xterm/lib/xterm.js', '/vendor/xterm.css': '@xterm/xterm/css/xterm.css' };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

// public/ 안의 파일만 내보낸다
function serveStatic(res, pathname) {
  const file = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
  return true;
}

function readTeam() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PUBLIC, '..', 'team.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

const server = http.createServer((req, res) => {
  // 이 서버는 파일 수정과 명령 실행이 가능하므로 다른 웹사이트의 요청은 막는다.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = new URL(req.url, 'http://local');
  const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

  if (req.method === 'GET') {
    // 팀마다 다른 값(공통 스킬 이름, 자주 쓰는 스킬)은 저장소에 올리지 않는 team.json 에 둔다
    if (url.pathname === '/team.js') return void res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(`window.TEAM = ${JSON.stringify(readTeam())};`);
    if (serveStatic(res, url.pathname)) return;
    if (Object.hasOwn(VENDOR, url.pathname)) {
      const file = path.join(IDE_MODULES, VENDOR[url.pathname]);
      if (!IDE_MODULES || !fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] });
      return void fs.createReadStream(file).pipe(res);
    }
    if (url.pathname === '/term') return void watchTerminal(url.searchParams.get('id'), req, res);
    if (url.pathname === '/overview') return void overview(url.searchParams.get('cwd')).then((data) => json(200, data), (e) => json(500, { error: e.message }));
    if (url.pathname === '/usage') return void readPlanUsage().then((usage) => json(200, usage));
    if (url.pathname === '/models') return void readPrices().then((map) => json(200, map));
    if (url.pathname === '/tree' || url.pathname === '/file') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      try {
        const allow = url.pathname === '/tree' ? insideWorkspace : editable;
        const target = allow(url.searchParams.get('ws'), url.searchParams.get('path'));
        return json(200, url.pathname === '/tree' ? listFolder(target) : readText(target));
      } catch (e) {
        return json(400, { error: e.code === 'ENOENT' ? '파일이 없습니다.' : e.message });
      }
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.sid = url.searchParams.get('sid') || '';
      clients.add(res);
      req.on('close', () => clients.delete(res));
      const s = sessions.get(res.sid);
      if (s) return replay(res, s);
      send(res, { type: 'reset' });
      for (const event of state.hub?.globals.values() || []) send(res, event);
      send(res, summary());
      return send(res, { type: 'loaded' });
    }
    return res.writeHead(404).end();
  }

  const action = req.method === 'POST' && url.pathname.startsWith('/api/') && actions[url.pathname.slice(5)];
  if (!action || req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on('end', async () => {
    try {
      json(200, (await action(JSON.parse(body || '{}'))) || {});
    } catch (e) {
      json(400, { error: e.message });
    }
  });
});

module.exports = { server };
