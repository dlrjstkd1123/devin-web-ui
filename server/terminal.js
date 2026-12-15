// CLI 터미널: PowerShell 을 띄워 그 안에서 Devin CLI 를 실행한다.
// 터미널 부품(node-pty)은 Devin IDE 에 들어 있는 것을 쓰므로 따로 설치하지 않는다.
//
// 채팅과 이어지는 방식: 한 대화는 한 곳에서만 열 수 있으므로 번갈아 넘겨받는다.
//   터미널을 열면 채팅이 대화를 놓고(session/close) CLI 가 이어받는다(devin -r).
//   채팅으로 돌아오면 터미널을 끄고 대화를 처음부터 다시 불러온다.
// 아직 아무 말도 안 한 대화는 저장 전이라 이어받을 수 없어, CLI 가 새 대화를 시작하고
// 거기서 말을 했으면 돌아올 때 그 대화를 채팅에 연다.
const path = require('path');
const { randomUUID } = require('crypto');
const { DEVIN, IDE_MODULES } = require('./config');
const { state, sessions } = require('./state');
const { sendState, broadcastSessions, emit } = require('./events');
const { ensureHub } = require('./hub');
const { ensureLive, createSession } = require('./sessions');

const terminals = new Map(); // id -> { id, key, cwd, sid, known, proc, exited, buffer, clients, seen }

const send = (res, event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
const size = (value, fallback) => Math.min(500, Math.max(2, Math.floor(value) || fallback));
const quote = (value) => `'${value.replace(/'/g, "''")}'`;

function loadPty() {
  try {
    return require(path.join(IDE_MODULES, 'node-pty'));
  } catch (error) {
    throw new Error('터미널 부품을 불러오지 못했습니다. Devin IDE 가 설치돼 있는지 확인해 주세요. ' + error.message.split('\n')[0]);
  }
}

// Devin 에 저장돼 있는 (말을 한 적이 있는) 대화
async function allSaved() {
  const hub = await ensureHub();
  const page = await hub.request('session/list', {});
  return (page.sessions || []).filter((s) => s._meta?.['cognition.ai/hasUserMessages'] !== false);
}
const savedSessions = async (cwd) => (await allSaved()).filter((s) => s.cwd.toLowerCase() === cwd.toLowerCase());

// 화면이 보고 있는 대화. 서버를 다시 켠 뒤에는 화면만 기억하고 있을 수 있어 저장된 목록에서도 찾는다
async function chatOf(sid) {
  if (!sid) return null;
  if (sessions.has(sid)) return sessions.get(sid);
  const saved = (await allSaved()).find((x) => x.sessionId === sid);
  if (!saved) return null;
  return Object.assign(createSession(saved.sessionId, saved.cwd, saved.title || '지난 대화'), { turns: 1 });
}

// 터미널을 끄고, 프로세스가 대화를 놓을 때까지 기다린다
async function stop(t) {
  terminals.delete(t.id);
  t.proc.kill();
  await Promise.race([t.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

// CLI 가 이어받았던 대화를 채팅이 다시 불러온다
async function takeBack(sid) {
  const s = sessions.get(sid);
  if (!s?.inTerminal) return;
  s.inTerminal = false;
  s.live = false;
  s.history = [];
  try {
    await ensureLive(s);
  } catch (error) {
    emit(s, { type: 'error', text: '터미널의 대화를 다시 불러오지 못했습니다. 탭을 다시 눌러 주세요. ' + error.message });
  }
  broadcastSessions();
}

async function openTerminal({ cwd, cols, rows, restart, sid }) {
  const chat = await chatOf(sid);
  const s = chat && chat.turns > 0 ? chat : null; // 이어받을 대화
  if (s) cwd = s.cwd;
  const key = s ? s.sid : cwd.toLowerCase();
  const old = [...terminals.values()].find((t) => t.key === key);
  if (old && !restart) return { id: old.id };
  if (s && (s.busy || s.opening)) throw new Error('답변이 끝난 뒤에 터미널을 열어 주세요.');
  if (old) await stop(old);
  const pty = loadPty();
  const known = s ? null : new Set((await savedSessions(cwd)).map((x) => x.sessionId));
  if (s) {
    if (s.live && state.hub) await state.hub.request('session/close', { sessionId: s.sid });
    s.live = false;
    s.inTerminal = true;
    sendState(s);
  }
  const env = { ...process.env };
  delete env.OPEN_BROWSER;
  const command = `& ${quote(DEVIN)}` + (s ? ` -r ${quote(s.sid)}` : '');
  let proc;
  try {
    proc = pty.spawn('powershell.exe', ['-NoLogo', '-NoExit', '-Command', command], {
      name: 'xterm-256color', cwd, env, cols: size(cols, 100), rows: size(rows, 30),
      useConptyDll: true, // 끌 때 별도 Node 프로세스를 띄우지 않는 방식 (IDE 실행 파일로 서버를 돌려도 안전)
    });
  } catch (error) {
    if (s) await takeBack(s.sid);
    throw error;
  }
  const t = { id: randomUUID(), key, cwd, sid: s?.sid, known, proc, buffer: '', clients: new Set(), seen: false };
  t.exited = new Promise((resolve) => proc.onExit(() => {
    resolve();
    if (!terminals.delete(t.id)) return;
    if (t.sid) takeBack(t.sid).catch(() => {}); // 셸까지 끝냈으면 바로 채팅에 돌려준다
    for (const res of t.clients) send(res, { exit: true });
  }));
  terminals.set(t.id, t);
  proc.onData((data) => {
    t.buffer = (t.buffer + data).slice(-200000);
    for (const res of t.clients) send(res, { data });
  });
  return { id: t.id };
}

// 채팅으로 돌아갈 때: 터미널을 끄고 대화를 넘겨받는다. 새로 생긴 대화가 있으면 알려 준다.
async function closeTerminal(id, sid) {
  const t = terminals.get(id);
  if (!t) {
    await takeBack(sid); // 터미널 안에서 셸까지 끝낸 경우
    return {};
  }
  await stop(t);
  if (t.sid) {
    await takeBack(t.sid);
    return {};
  }
  const made = (await savedSessions(t.cwd))
    .filter((x) => !t.known.has(x.sessionId))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  return made ? { next: { sid: made.sessionId, cwd: made.cwd, title: made.title || '터미널 대화', updatedAt: made.updatedAt } } : {};
}

// 화면이 붙으면 지금까지의 출력을 먼저 보내고 이어서 보낸다
function watchTerminal(id, req, res) {
  const t = terminals.get(id);
  if (!t) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  send(res, { reset: true, data: t.buffer, replay: t.seen });
  t.seen = true;
  t.clients.add(res);
  req.on('close', () => {
    t.clients.delete(res);
    // 새로고침·창 닫기로 보는 화면이 없어지면 대화를 채팅에 돌려준다
    if (t.sid) setTimeout(() => { if (terminals.get(t.id) === t && !t.clients.size) closeTerminal(t.id).catch(() => {}); }, 8000);
  });
}

const writeTerminal = (id, data) => terminals.get(id)?.proc.write(String(data));
const resizeTerminal = (id, cols, rows) => terminals.get(id)?.proc.resize(size(cols, 100), size(rows, 30));
const closeAllTerminals = () => { for (const t of terminals.values()) t.proc.kill(); terminals.clear(); };

module.exports = { openTerminal, closeTerminal, watchTerminal, writeTerminal, resizeTerminal, closeAllTerminals };
