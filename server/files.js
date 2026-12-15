// 파일 탐색과 저장 (워크스페이스 안만)
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { allWorkspaces } = require('./workspaces');
const { userMcpFile } = require('./mcp');

// 워크스페이스에 속한 폴더 안의 것만 읽는다. 링크를 따라 밖으로 나가는 것도 막는다.
function insideWorkspace(id, target) {
  const workspace = allWorkspaces().find((w) => w.id.toLowerCase() === String(id).toLowerCase());
  if (!workspace || !target) throw new Error('워크스페이스를 찾을 수 없습니다.');
  const real = fs.realpathSync(path.resolve(target));
  const within = workspace.folders.some((folder) => {
    const relative = path.relative(fs.realpathSync(folder), real);
    return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
  });
  if (!within) throw new Error('워크스페이스 밖의 파일입니다.');
  return real;
}

const isMcpFile = (target) => path.resolve(String(target)).toLowerCase() === path.resolve(userMcpFile()).toLowerCase();
// 열고 저장할 수 있는 파일: 워크스페이스 안의 파일과, 예외로 내 MCP 설정파일 하나
const editable = (id, target) => (target && isMcpFile(target) ? path.resolve(target) : insideWorkspace(id, target));

function listFolder(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.name !== '.git')
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), dir: e.isDirectory() }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
  return { entries: entries.slice(0, 1000), more: Math.max(0, entries.length - 1000) };
}

const versionOf = (buffer) => createHash('sha1').update(buffer).digest('hex');

function readText(file) {
  const { size } = fs.statSync(file);
  if (size > 1e6) return { note: '파일이 1MB 보다 커서 열지 않았습니다.' };
  const buffer = fs.readFileSync(file);
  if (buffer.includes(0)) return { note: '글자 파일이 아니라서 보여줄 수 없습니다.' };
  const version = versionOf(buffer);
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'UTF-8', version };
  } catch {
    return { text: new TextDecoder('euc-kr').decode(buffer), encoding: 'EUC-KR', version };
  }
}

// 원래의 BOM 과 줄바꿈(CRLF)을 지켜서 저장한다. 연 뒤에 파일이 바뀌었으면 덮어쓰지 않는다.
function writeText(file, text, version, force) {
  const buffer = fs.readFileSync(file);
  if (!force && versionOf(buffer) !== version) return { conflict: true };
  let original;
  try {
    original = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
  } catch {
    throw new Error('UTF-8 이 아닌 파일은 깨질 수 있어 저장하지 않습니다.');
  }
  let next = text.replace(/\r\n/g, '\n');
  if (original.includes('\r\n')) next = next.replace(/\n/g, '\r\n');
  if (original.startsWith('\uFEFF')) next = '\uFEFF' + next.replace(/^\uFEFF/, '');
  const bytes = Buffer.from(next);
  fs.writeFileSync(file, bytes);
  return { version: versionOf(bytes) };
}

module.exports = { insideWorkspace, isMcpFile, editable, listFolder, readText, writeText };
