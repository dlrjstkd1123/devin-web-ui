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
const search = require('./search');
const { actions } = require('./actions');
const { watchTerminal, liveSessions } = require('./terminal');
const { listTranscripts, readTranscript } = require('./transcripts');
const { workspaceOf } = require('./workspaces');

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

const IMAGES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon' };
const FONTS = { '/vendor/mono.ttf': 'JetBrainsMono-Regular.ttf', '/vendor/mono-italic.ttf': 'JetBrainsMono-Italic.ttf' };
function findFont(name) {
  const roots = [process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'JetBrains'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  for (const root of roots) {
    let apps = [];
    try { apps = fs.readdirSync(root); } catch { continue; }
    for (const app of apps) {
      const file = path.join(root, app, 'jbr', 'lib', 'fonts', name);
      if (fs.existsSync(file)) return file;
    }
  }
}

function readTeam() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PUBLIC, '..', 'team.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

const { subagentsState } = require('./subagents');
const { reviewState } = require('./review-limit');
const { gitStatus, gitHead } = require('./git');
const erd = require('./erd');
const pub = require('./publish');

const server = http.createServer((req, res) => {
  // 이 서버는 파일 수정과 명령 실행이 가능하므로 다른 웹사이트의 요청은 막는다.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = new URL(req.url, 'http://local');
  const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

  if (req.method === 'GET') {
    // 팀마다 다른 값(공통 스킬 이름, 자주 쓰는 스킬)은 저장소에 올리지 않는 team.json 에 둔다
    if (url.pathname === '/team.js') return void res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(`window.TEAM = ${JSON.stringify(readTeam())};`);
    if (serveStatic(res, url.pathname)) return;
    if (Object.hasOwn(FONTS, url.pathname)) {
      const font = findFont(FONTS[url.pathname]);
      if (!font) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'font/ttf', 'cache-control': 'max-age=86400' });
      return void fs.createReadStream(font).pipe(res);
    }
    if (Object.hasOwn(VENDOR, url.pathname)) {
      const file = path.join(IDE_MODULES, VENDOR[url.pathname]);
      if (!IDE_MODULES || !fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] });
      return void fs.createReadStream(file).pipe(res);
    }
    if (url.pathname === '/term') return void watchTerminal(url.searchParams.get('id'), req, res);
    if (url.pathname === '/transcripts' || url.pathname === '/transcript') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      try {
        if (url.pathname === '/transcripts') return json(200, listTranscripts(workspaceOf(url.searchParams.get('ws')).folders));
        return json(200, readTranscript(url.searchParams.get('agent'), url.searchParams.get('id')));
      } catch (e) { return json(500, { error: e.message }); }
    }
    if (url.pathname === '/termsessions') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      return void liveSessions().then((list) => json(200, list), (e) => json(500, { error: e.message }));
    }
    if (url.pathname === '/overview') return void overview(url.searchParams.get('cwd')).then((data) => json(200, data), (e) => json(500, { error: e.message }));
    if (url.pathname === '/usage') return void readPlanUsage().then((usage) => json(200, usage));
    if (url.pathname === '/subagents') return json(200, { ...subagentsState(), ...reviewState() });
    if (url.pathname === '/models') return void readPrices().then((map) => json(200, map));
    if (url.pathname === '/erd') return void erd.status(url.searchParams.get('ws')).then((data) => json(200, data), (e) => json(500, { error: e.message }));
    if (url.pathname === '/erdtables') return void erd.baseInfo(url.searchParams.get('ws')).then((data) => json(200, data || {}), (e) => json(500, { error: e.message }));
    if (url.pathname === '/erdfile') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      let file;
      try { file = erd.download(url.searchParams.get('path')); } catch { return res.writeHead(404).end(); }
      res.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return void fs.createReadStream(file).pipe(res);
    }
    if (url.pathname === '/pubimg') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      const file = pub.image(url.searchParams.get('ws'), String(url.searchParams.get('name')));
      if (!file) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return void fs.createReadStream(file).pipe(res);
    }
    if (url.pathname === '/gitstatus') return void gitStatus(url.searchParams.get('ws')).then((data) => json(200, data), (e) => json(500, { error: e.message }));
    if (url.pathname === '/githead') {
      try {
        const ws = url.searchParams.get('ws');
        const target = String(url.searchParams.get('path'));
        const file = fs.existsSync(target) ? insideWorkspace(ws, target) : path.join(insideWorkspace(ws, path.dirname(target)), path.basename(target));
        return void gitHead(file).then((data) => json(200, data), (e) => json(500, { error: e.message }));
      } catch (error) {
        return json(400, { error: error.message });
      }
    }
    if (url.pathname === '/image') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      try {
        const file = insideWorkspace(url.searchParams.get('ws'), url.searchParams.get('path'));
        const type = IMAGES[path.extname(file).toLowerCase()];
        if (!type || fs.statSync(file).size > 2e7) return res.writeHead(404).end();
        res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff' });
        return void fs.createReadStream(file).pipe(res);
      } catch {
        return res.writeHead(404).end();
      }
    }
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
    if (url.pathname === '/everywhere' || url.pathname === '/grep' || url.pathname === '/modules') {
      if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
      try {
        const q = url.searchParams;
        const ws = q.get('ws');
        const exts = (q.get('exts') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
        if (url.pathname === '/modules') return json(200, { modules: search.modulesOf(ws) });
        if (url.pathname === '/everywhere') return json(200, search.everywhere(ws, { q: q.get('q'), tab: q.get('tab'), all: q.get('all') === '1', exts, limit: Math.min(300, Number(q.get('limit')) || 15) }));
        let only = null;
        try { only = q.get('only') ? JSON.parse(q.get('only')) : null; } catch { only = null; }
        return json(200, search.findText(ws, { q: q.get('q'), matchCase: q.get('case') === '1', word: q.get('word') === '1', regex: q.get('regex') === '1', multi: q.get('multi') === '1', mask: q.get('mask'), only, dir: q.get('dir'), module: q.get('module'), exts }));
      } catch (e) {
        return json(400, { error: e.message });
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

  // 엑셀·XML 올리기 (글자가 아니라 파일 그대로 받는다)
  if (req.method === 'POST' && url.pathname === '/erdfile') {
    if (req.headers['x-devin-ui'] !== '1') return res.writeHead(404).end();
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 3e7) return req.destroy(); chunks.push(c); });
    return void req.on('end', () => {
      try {
        erd.saveFile(url.searchParams.get('ws'), url.searchParams.get('kind'), String(url.searchParams.get('name')), Buffer.concat(chunks));
        json(200, {});
      } catch (e) {
        json(400, { error: e.message });
      }
    });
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
