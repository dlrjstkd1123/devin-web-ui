// Devin 프로세스(devin acp)와 주고받기
const { spawn, execFile } = require('child_process');
const { DEVIN, DEVIN_HELP } = require('./config');
const { state, sessions } = require('./state');
const { emit, broadcastSessions, sendState } = require('./events');
const { trackMcp, trackMcpCall } = require('./mcp');
const { installHook, hookEnv } = require('./review-limit');
const { onUpdate } = require('./updates');

function startHub() {
  installHook();
  const proc = spawn(DEVIN, ['acp'], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ...hookEnv() } });
  const h = { proc, nextId: 1, waiting: new Map(), mcp: new Map(), lost: new Set(), globals: new Map(), helpers: new Map() };
  h.write = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  h.request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = h.nextId++;
      h.waiting.set(id, { resolve, reject });
      h.write({ id, method, params });
    });

  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (state.hub === h) handle(h, msg);
    }
  });

  const fail = (reason) => {
    for (const w of h.waiting.values()) w.reject(new Error(reason));
    h.waiting.clear();
    if (state.hub !== h) return;
    state.hub = null;
    for (const s of sessions.values()) {
      if (s.busy) emit(s, { type: 'error', text: reason });
      s.live = false;
      s.busy = false;
      s.permissions.clear();
      sendState(s);
    }
    broadcastSessions();
  };
  proc.on('error', (e) => fail(e.code === 'ENOENT' ? DEVIN_HELP : `devin 실행 실패: ${e.message}`));
  proc.on('exit', (code) => fail(`devin 프로세스가 종료됐습니다 (코드 ${code})`));
  proc.stdin.on('error', () => {});
  h.ready = h.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  return h;
}

// 팀 플러그인(공통 스킬)은 새 대화만으로는 안 내려올 때가 있어 서버가 켜질 때 한 번 받아 온다
let pluginsUpdated = Promise.resolve();
const updatePlugins = () => {
  pluginsUpdated = new Promise((resolve) => execFile(DEVIN, ['plugins', 'update'], { timeout: 60000 }, () => resolve()));
};

async function ensureHub() {
  await pluginsUpdated;
  const h = (state.hub ||= startHub());
  await h.ready;
  return h;
}

function handle(h, msg) {
  if (!msg.method) {
    const w = h.waiting.get(msg.id);
    if (!w) return;
    h.waiting.delete(msg.id);
    if (msg.error) w.reject(new Error(msg.error.data?.message || msg.error.message));
    else w.resolve(msg.result);
    return;
  }
  if (msg.method === '_cognition.ai/output') return trackMcp(h, msg.params);
  // 화면에 보이지 않는 임시 대화(rewrite.js): 글만 모으고 도구 사용은 모두 거절한다
  const helper = h.helpers.get(msg.params?.sessionId);
  if (helper) {
    if (msg.method === 'session/update') helper(msg.params.update);
    else if (msg.id !== undefined) h.write({ id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
    return;
  }
  const s = sessions.get(msg.params?.sessionId);
  if (msg.method === 'session/update') {
    if (s && !s.loading) trackMcpCall(h, msg.params.update); // 지난 대화를 불러올 때 나오는 옛 실패는 세지 않는다
    return s && onUpdate(s, msg.params.update);
  }
  if (msg.id === undefined) return; // 그 밖의 알림은 화면에 필요 없음
  if (msg.method === 'session/request_permission' && s) {
    s.permissions.set(String(msg.id), msg.id);
    emit(s, { type: 'permission', requestId: String(msg.id), toolCall: msg.params.toolCall, options: msg.params.options });
    return broadcastSessions();
  }
  h.write({ id: msg.id, error: { code: -32601, message: 'Not supported by this client' } });
}

function answerPermission(s, requestId, optionId) {
  const id = s.permissions.get(requestId);
  if (id === undefined || !state.hub) return;
  s.permissions.delete(requestId);
  const outcome = optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' };
  state.hub.write({ id, result: { outcome } });
  emit(s, { type: 'permission_done', requestId, optionId: optionId || null });
  broadcastSessions();
}

module.exports = { ensureHub, updatePlugins, answerPermission };
