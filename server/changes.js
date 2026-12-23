// 변경 승인/거부
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clients } = require('./state');
const { send } = require('./events');

// 아직 승인·거부하지 않은 변경은 서버를 다시 켜도 남도록 이 PC 에 저장해 둔다
const STORE = path.join(process.env.LOCALAPPDATA || os.homedir(), 'devin-ui', 'changes');
const storeFile = (sid) => (/^[\w-]+$/.test(sid) ? path.join(STORE, sid + '.json') : null);

function loadChanges(sid) {
  try {
    return new Map(JSON.parse(fs.readFileSync(storeFile(sid), 'utf8')));
  } catch {
    return new Map();
  }
}

function saveChanges(s) {
  const file = storeFile(s.sid);
  if (!file) return;
  try {
    if (!s.changes.size) return fs.rmSync(file, { force: true });
    fs.mkdirSync(STORE, { recursive: true });
    fs.writeFileSync(file, JSON.stringify([...s.changes]));
  } catch (error) {
    console.error('변경 목록을 저장하지 못했습니다:', error.message);
  }
}

// 승인하기 전까지 파일마다 '수정 전 / 수정 후' 를 갖고 있다가, 거부하면 수정 전으로 되돌린다.
function trackChange(s, update) {
  const diffs = Array.isArray(update.content) ? update.content.filter((c) => c.type === 'diff') : [];
  if (diffs.length) s.edits.set(update.toolCallId, diffs);
  if (update.status === 'failed') s.edits.delete(update.toolCallId);
  if (update.status !== 'completed' || !s.edits.has(update.toolCallId)) return;
  for (const d of s.edits.get(update.toolCallId)) {
    const prev = s.changes.get(d.path);
    // 그 사이 다른 곳에서 고쳤다면 앞선 변경은 승인한 것으로 보고, 이번 변경만 되돌릴 수 있게 한다.
    const before = prev && prev.after === d.oldText ? prev.before : d.oldText ?? null;
    if (before === d.newText) s.changes.delete(d.path);
    else s.changes.set(d.path, { before, after: d.newText });
  }
  s.edits.delete(update.toolCallId);
  sendChanges(s);
}

const changesOf = (s) => ({
  type: 'changes',
  list: [...s.changes].map(([file, c]) => {
    const tooBig = (c.before?.length || 0) + c.after.length > 3000000;
    return { file, isNew: c.before === null, tooBig, ...(tooBig ? {} : { before: c.before, after: c.after }) };
  }),
});
const sendChanges = (s) => {
  saveChanges(s);
  for (const res of clients) if (res.sid === s.sid) send(res, changesOf(s));
};

function revert(file, { before, after }) {
  if (!fs.existsSync(file)) throw new Error('파일이 이미 없습니다');
  const buffer = fs.readFileSync(file);
  const text = buffer.toString('utf8');
  if (!Buffer.from(text).equals(buffer)) throw new Error('UTF-8 이 아닌 파일이라 직접 되돌려 주세요');
  // Devin 은 줄바꿈을 LF 로 알려주므로 맞춰서 비교하고, 원래 CRLF 였으면 CRLF 로 되돌린다.
  const unix = (value) => value.replace(/\r\n/g, '\n');
  if (unix(text) !== unix(after)) throw new Error('그 뒤에 파일이 다시 바뀌어서 되돌리지 않았습니다');
  if (before === null) return fs.unlinkSync(file);
  fs.writeFileSync(file, text.includes('\r\n') ? unix(before).replace(/\n/g, '\r\n') : before);
}

module.exports = { loadChanges, trackChange, changesOf, sendChanges, revert };
