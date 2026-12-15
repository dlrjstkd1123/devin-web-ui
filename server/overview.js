// 워크스페이스 목록과 그 안의 지난 대화
const os = require('os');
const { state } = require('./state');
const { summary } = require('./events');
const { isDirectory, toWorkspace, allWorkspaces } = require('./workspaces');
const { showConfiguredMcp, showSkills } = require('./mcp');
const { ensureHub } = require('./hub');

// Devin 이 저장해 둔 지난 대화 목록
async function pastSessions() {
  const h = await ensureHub();
  const all = [];
  let cursor;
  do {
    const page = await h.request('session/list', cursor ? { cursor } : {});
    all.push(...(page.sessions || []));
    cursor = page.nextCursor;
  } while (cursor && all.length < 500);
  const temp = os.tmpdir().toLowerCase();
  return all.filter((s) => s._meta?.['cognition.ai/hasUserMessages'] !== false && !s.cwd.toLowerCase().startsWith(temp) && isDirectory(s.cwd));
}

// 워크스페이스 목록과, 고른 워크스페이스의 대화 목록
async function overview(target) {
  const past = await pastSessions();
  const workspaces = allWorkspaces();
  if (!workspaces.length) workspaces.push(toWorkspace(process.cwd()));
  const wanted = String(target || '').toLowerCase();
  const current = workspaces.find((w) => w.id.toLowerCase() === wanted)
    || workspaces.find((w) => w.folders.some((f) => f.toLowerCase() === wanted))
    || workspaces[0];
  const folders = new Set(current.folders.map((f) => f.toLowerCase()));
  const mine = (s) => folders.has(s.cwd.toLowerCase());
  state.cwd = current.folders[0]; // MCP 를 다시 불러올 때 기준으로 쓴다
  showConfiguredMcp(current.folders[0]); // 대화를 열기 전에도 MCP 목록과 켜짐 상태를 보여 준다
  showSkills(current.folders[0]);
  // 첫 화면용: 워크스페이스마다 마지막으로 나눈 대화. 다른 곳에서 열려 있는 것은 뺀다
  const newest = [...past].filter((s) => !(s._meta?.['cognition.ai/isLocked'] && s._meta['cognition.ai/lockHolderPid'] !== state.hub?.proc.pid)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const taken = new Set();
  const recent = workspaces.map((w) => {
    const inside = new Set(w.folders.map((f) => f.toLowerCase()));
    const s = newest.find((x) => inside.has(x.cwd.toLowerCase()) && !taken.has(x.sessionId));
    if (!s) return null;
    taken.add(s.sessionId);
    return { ws: w.id, name: w.name, sid: s.sessionId, cwd: s.cwd, title: s.title || '제목 없음', updatedAt: s.updatedAt };
  }).filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 5);
  const list = new Map(past.filter(mine).map((s) => [s.sessionId, { sid: s.sessionId, cwd: s.cwd, title: s.title || '제목 없음', updatedAt: s.updatedAt, locked: Boolean(s._meta?.['cognition.ai/isLocked']) && s._meta['cognition.ai/lockHolderPid'] !== state.hub?.proc.pid }]));
  for (const s of summary().list) if (mine(s)) list.set(s.sid, { ...list.get(s.sid), ...s, locked: false });
  return {
    workspaces: workspaces.map(({ id, name, folders }) => ({ id, name, folders })),
    current: current.id,
    recent,
    sessions: [...list.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 40),
  };
}

module.exports = { overview };
