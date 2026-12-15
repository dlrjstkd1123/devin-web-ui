// 화면으로 보내기
const { state, sessions, clients } = require('./state');

const send = (res, event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
const broadcast = (event) => { for (const res of clients) send(res, event); };

// 대화에 속한 이벤트: 기록해 두고 그 대화를 보고 있는 화면에만 보낸다.
function emit(s, event) {
  s.history.push(event);
  for (const res of clients) if (res.sid === s.sid) send(res, event);
}

// MCP 처럼 모든 대화가 함께 쓰는 정보
function emitGlobal(event) {
  state.hub?.globals.set(`${event.type}:${event.name}`, { ...state.hub.globals.get(`${event.type}:${event.name}`), ...event });
  broadcast(event);
}

const summary = () => ({
  type: 'sessions',
  list: [...sessions.values()].filter((s) => !s.hidden).map((s) => ({ sid: s.sid, cwd: s.cwd, title: s.title, busy: s.busy, waiting: s.permissions.size > 0, updatedAt: s.updatedAt })),
});
const broadcastSessions = () => broadcast(summary());

const stateOf = (s) => ({
  type: 'state',
  ready: s.live,
  busy: s.busy,
  modes: s.modes,
  modeId: s.modeId,
  configOptions: s.config,
});
const sendState = (s) => { for (const res of clients) if (res.sid === s.sid) send(res, stateOf(s)); };

module.exports = { send, broadcast, emit, emitGlobal, summary, broadcastSessions, stateOf, sendState };
