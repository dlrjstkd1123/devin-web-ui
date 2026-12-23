// 대화: 만들기, 불러오기, 다시 연결
const { state, sessions, clients } = require('./state');
const { send, broadcast, emit, summary, stateOf } = require('./events');
const { showConfiguredMcp } = require('./mcp');
const { changesOf, loadChanges } = require('./changes');
const { compact } = require('./history');
const { ensureHub } = require('./hub');

function createSession(sid, cwd, title) {
  const s = { sid, cwd, title, history: [], meta: new Map(), permissions: new Map(), edits: new Map(), changes: loadChanges(sid), rejected: [], live: false, busy: false, turns: 0, updatedAt: new Date().toISOString() };
  sessions.set(sid, s);
  return s;
}

const roots = (extra) => (extra?.length ? { additionalDirectories: extra } : {});

async function newSession(cwd, extra = []) {
  const h = await ensureHub();
  const result = await h.request('session/new', { cwd, ...roots(extra), mcpServers: [] });
  const s = sessions.get(result.sessionId) || createSession(result.sessionId, cwd, '새 대화');
  s.extra = extra;
  Object.assign(s, { live: true, modes: result.modes, modeId: s.modeId || result.modes?.currentModeId, config: s.config || result.configOptions });
  showConfiguredMcp(cwd);
  return s;
}

// 현재 Devin 프로세스에 불러와져 있지 않은 대화를 불러온다.
function ensureLive(s) {
  if (s.inTerminal) return Promise.reject(new Error('이 대화는 CLI 터미널에서 쓰는 중입니다. 터미널 버튼을 눌러 연 뒤 "채팅" 으로 돌아와 주세요.'));
  if (s.live) return Promise.resolve(s);
  s.opening ||= (async () => {
    const h = await ensureHub();
    s.loading = s.history.length ? 'discard' : 'collect';
    try {
      const result = await h.request('session/load', { sessionId: s.sid, cwd: s.cwd, ...roots(s.extra), mcpServers: [] });
      if (s.loading === 'collect' && s.history.length) s.history = [...compact(s.history), { type: 'turn_end' }];
      s.turns ||= 1;
      Object.assign(s, { live: true, modes: result.modes, modeId: result.modes?.currentModeId || s.modeId, config: result.configOptions || s.config });
      // 불러오는 동안 화면에 붙어 있던 곳에는 모은 기록을 다시 보낸다.
      for (const res of clients) if (res.sid === s.sid) replay(res, s);
      showConfiguredMcp(s.cwd);
      return s;
    } finally {
      s.loading = null;
      s.opening = null;
    }
  })();
  return s.opening;
}

function replay(res, s) {
  send(res, { type: 'reset' });
  send(res, { type: 'view', cwd: s.cwd, sid: s.sid });
  for (const event of state.hub?.globals.values() || []) send(res, event);
  send(res, summary());
  for (const event of s.meta.values()) send(res, event);
  for (const event of s.history) send(res, event);
  send(res, changesOf(s));
  send(res, stateOf(s));
  send(res, { type: 'loaded' });
}

// MCP 설정은 Devin 이 시작할 때 읽으므로, 바꾸면 Devin 을 다시 켜고 보고 있는 대화를 다시 불러온다.
let reloadTimer;
let reloadPending = false;
function scheduleReload() {
  reloadPending = true;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(reload, 1500); // 스위치를 연달아 누르면 한 번만 다시 켠다
}

async function reload() {
  if ([...sessions.values()].some((s) => s.busy || s.opening)) return; // 작업이 끝날 때 다시 시도한다
  reloadPending = false;
  const old = state.hub;
  state.hub = null;
  old?.proc.kill();
  for (const s of sessions.values()) { s.live = false; s.permissions.clear(); }
  broadcast({ type: 'reloading' });
  const viewed = new Set([...clients].map((res) => res.sid));
  // 보고 있지 않은 빈 대화는 다시 불러올 수 없으므로 목록에서 뺀다.
  for (const s of sessions.values()) if (!s.turns && !viewed.has(s.sid)) sessions.delete(s.sid);
  for (const sid of viewed) {
    const s = sessions.get(sid);
    if (!s || s.inTerminal) continue;
    try {
      if (s.turns) await ensureLive(s);
      else await replaceEmpty(s);
    } catch (error) {
      emit(s, { type: 'error', text: 'MCP 변경을 적용하지 못했습니다. 새 대화를 눌러 주세요. ' + error.message });
    }
  }
  await warmUp();
}

// 열어 둔 대화가 없으면 MCP 가 접속을 시작하지 않아 계속 '대기' 로 남는다.
// 목록에 보이지 않는 빈 대화를 하나 열어 접속시킨다 (말을 주고받지 않으면 저장되지 않는다)
async function warmUp() {
  if (!clients.size || !state.cwd || [...sessions.values()].some((s) => s.live)) return;
  try {
    (await newSession(state.cwd)).hidden = true;
  } catch (error) {
    broadcast({ type: 'error', text: 'MCP 를 다시 불러오지 못했습니다. ' + error.message });
  }
}

// 아직 주고받은 말이 없는 대화는 불러올 것이 없으므로 새로 만들어 바꿔 준다.
async function replaceEmpty(old) {
  const s = await newSession(old.cwd, old.extra);
  const h = state.hub;
  if (old.modeId && old.modeId !== s.modeId) {
    await h.request('session/set_mode', { sessionId: s.sid, modeId: old.modeId });
    s.modeId = old.modeId;
  }
  for (const id of ['model', 'thought_level', 'speed']) {
    const value = old.config?.find((c) => c.id === id)?.currentValue;
    if (!value || s.config?.find((c) => c.id === id)?.currentValue === value) continue;
    const changed = await h.request('session/set_config_option', { sessionId: s.sid, configId: id, value });
    s.config = changed?.configOptions || s.config;
  }
  sessions.delete(old.sid);
  for (const res of clients) if (res.sid === old.sid) send(res, { type: 'switch', sid: s.sid });
}

function find(sid) {
  const s = sessions.get(sid);
  if (!s) throw new Error('대화를 선택하거나 새 대화를 시작하세요.');
  return s;
}

const isReloadPending = () => reloadPending;

module.exports = { createSession, newSession, ensureLive, replay, scheduleReload, isReloadPending, find };
