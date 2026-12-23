// CLI 터미널: PowerShell 을 띄워 그 안에서 Devin CLI 를 실행한다.
// 터미널 부품(node-pty)은 Devin IDE 에 들어 있는 것을 쓰므로 따로 설치하지 않는다.
//
// 채팅과 이어지는 방식: 한 대화는 한 곳에서만 열 수 있으므로 번갈아 넘겨받는다.
//   터미널을 열면 채팅이 대화를 놓고(session/close) CLI 가 이어받는다(devin -r).
//   채팅으로 돌아오면 터미널을 끄고 대화를 처음부터 다시 불러온다.
// 아직 아무 말도 안 한 대화는 저장 전이라 이어받을 수 없어, CLI 가 새 대화를 시작하고
// 거기서 말을 했으면 돌아올 때 그 대화를 채팅에 연다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { DEVIN, IDE_MODULES } = require('./config');
const { state, sessions } = require('./state');
const { sendState, broadcastSessions, emit } = require('./events');
const { ensureHub } = require('./hub');
const { listTranscripts, userMessages } = require('./transcripts');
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

// Claude Code / Codex 는 채팅과 대화를 넘겨받지 않고, 그 폴더에서 따로 실행한다
const AGENTS = { claude: 'claude', codex: 'codex' };
const resumeArgs = (agent, id) => (!id ? '' : agent === 'claude' ? ` --resume ${quote(id)}` : ` resume ${quote(id)}`);

// Claude 터미널이 지금 열어 둔 대화 번호를 알려 주는 훅 (실행할 때만 붙이므로 사용자의 설정 파일은 건드리지 않는다)
const TERM_DIR = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'devin-ui', 'term');
function hookSettings() {
  const file = path.join(path.dirname(TERM_DIR), 'claude-term.json');
  const command = `"${process.execPath}" "${path.join(__dirname, 'term-hook.js')}"`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command }] }] } }));
  return file;
}
// Codex 는 훅을 쓰려면 사용자가 따로 믿음 확인을 해야 해서, 터미널 화면에 보이는 사용자의 말과 대화 파일을 맞춰 찾는다
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>]/g, '');
function guessCodex(t) {
  if (t.guess && t.guess.len === t.buffer.length && Date.now() - t.guess.at < 3000) return t.guess.id;
  const screen = strip(t.buffer);
  const shown = [...screen.matchAll(/› (.+?)(?= {2,}|$)/gm)].map((m) => m[1].replace(/\s+/g, ' ').trim()).filter((s) => s && !s.startsWith('Ask Codex'));
  let best;
  if (shown.length) {
    for (const c of listTranscripts([t.cwd]).filter((x) => x.agent === 'codex')) {
      const said = userMessages(c.id);
      if (!said.length || !said.every((m) => shown.some((s) => s.startsWith(m) || m.startsWith(s)))) continue;
      if (!best || said.length > best.n || (said.length === best.n && c.updatedAt > best.at)) best = { id: c.id, n: said.length, at: c.updatedAt };
    }
  }
  t.guess = { len: t.buffer.length, at: Date.now(), id: best?.id };
  return t.guess.id;
}
function liveOf(t) {
  if (t.agent === 'codex') return guessCodex(t);
  try { return JSON.parse(fs.readFileSync(path.join(TERM_DIR, t.id + '.json'), 'utf8')).sessionId; } catch { return undefined; }
}
// 열려 있는 Claude · Codex 터미널과, 지금 그 안에서 열려 있는 대화 번호
async function liveSessions() {
  const out = [];
  for (const t of terminals.values()) {
    if (t.agent) { out.push({ key: 'term:' + t.agent + ':' + (t.resume || 'new'), agent: t.agent, sessionId: liveOf(t) }); continue; }
    // Devin CLI: 채팅에서 넘겨받은 대화는 번호를 알고, 새로 시작한 터미널은 켠 뒤에 저장된 대화를 찾는다
    let sessionId = t.sid, title;
    if (sessionId) title = sessions.get(sessionId)?.title;
    else if (t.known) {
      const made = (await savedSessions(t.cwd).catch(() => [])).filter((x) => !t.known.has(x.sessionId)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
      if (made) { sessionId = made.sessionId; title = made.title; }
    }
    out.push({ key: 'term:devin:' + (t.sid || 'new'), agent: 'devin', sessionId, title });
  }
  return out;
}

async function openTerminal({ cwd, cols, rows, restart, sid, agent, resume }) {
  if (agent && !Object.hasOwn(AGENTS, agent)) throw new Error('알 수 없는 도구입니다.');
  if (resume && !/^[\w-]+$/.test(String(resume))) throw new Error('잘못된 대화 번호입니다.');
  const chat = agent ? null : await chatOf(sid);
  const s = chat && chat.turns > 0 ? chat : null; // 이어받을 대화
  if (s) cwd = s.cwd;
  const key = agent ? `${agent}:${resume || ''}:${cwd.toLowerCase()}` : s ? s.sid : cwd.toLowerCase();
  const old = [...terminals.values()].find((t) => t.key === key);
  if (old && !restart) return { id: old.id };
  if (s && (s.busy || s.opening)) throw new Error('답변이 끝난 뒤에 터미널을 열어 주세요.');
  if (old) await stop(old);
  const pty = loadPty();
  const known = s || agent ? null : new Set((await savedSessions(cwd)).map((x) => x.sessionId));
  if (s) {
    if (s.live && state.hub) await state.hub.request('session/close', { sessionId: s.sid });
    s.live = false;
    s.inTerminal = true;
    sendState(s);
  }
  const id = randomUUID();
  const env = { ...process.env, DEVIN_UI_TERM: id };
  delete env.OPEN_BROWSER;
  const command = agent ? `& ${AGENTS[agent]}` + (agent === 'claude' ? ` --settings ${quote(hookSettings())}` : '') + resumeArgs(agent, resume) : `& ${quote(DEVIN)}` + (s ? ` -r ${quote(s.sid)}` : '');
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
  const t = { id, key, cwd, agent, resume, startedAt: Date.now(), sid: s?.sid, known, proc, buffer: '', clients: new Set(), seen: false };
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
  if (t.agent) return {};
  if (t.sid) {
    await takeBack(t.sid);
    return {};
  }
  const made = (await savedSessions(t.cwd))
    .filter((x) => !t.known.has(x.sessionId))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  return made ? { next: { sid: made.sessionId, cwd: made.cwd, title: made.title || '터미널 대화', updatedAt: made.updatedAt } } : {};
}

// 탭을 닫을 때: 그 폴더의 해당 도구 터미널을 끈다
async function killTerminal({ cwds, agent, resume, createdAt }) {
  const all = [...terminals.values()];
  const keyOf = (c, r) => `${agent}:${r || ''}:${c.toLowerCase()}`;
  let t;
  for (const c of cwds) {
    t = all.find((x) => x.key === keyOf(c, resume) || (resume && x.agent === agent && liveOf(x) === resume)); // /resume 으로 바뀐 대화도 찾는다
    // 새로 시작한 터미널은 대화 번호를 모른다. 그 터미널이 켜진 뒤에 생긴 대화면 같은 것으로 본다
    if (!t && (!resume || createdAt)) {
      const fresh = all.find((x) => x.key === keyOf(c, ''));
      if (fresh && (!createdAt || fresh.startedAt <= Date.parse(createdAt) + 2000)) t = fresh;
    }
    if (t) break;
  }
  if (t) await stop(t);
  return {};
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

module.exports = { liveSessions, killTerminal, openTerminal, closeTerminal, watchTerminal, writeTerminal, resizeTerminal, closeAllTerminals };
