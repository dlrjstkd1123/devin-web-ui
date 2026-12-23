// git 상태 읽기 (보기 전용). 커밋·푸시처럼 저장소를 바꾸는 일은 하지 않는다
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { allWorkspaces } = require('./workspaces');

// fsmonitor 는 저장소 설정에 적힌 프로그램을 실행할 수 있어 끈다. 잠금은 IDE 와 부딪치지 않게 잡지 않는다
const git = (cwd, args) => new Promise((resolve) => {
  execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-C', cwd, ...args],
    { encoding: 'buffer', maxBuffer: 2e7, timeout: 15000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
    (error, out) => resolve(error ? null : out));
});
const text = async (cwd, args) => (await git(cwd, args))?.toString('utf8').replace(/\n$/, '') ?? null;

// 폴더 자체가 저장소가 아니면 바로 아래의 저장소를 찾는다
async function reposOf(folder) {
  if ((await text(folder, ['rev-parse', '--show-toplevel'])) !== null) return [folder];
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch {}
  return entries.filter((e) => e.isDirectory() && fs.existsSync(path.join(folder, e.name, '.git'))).map((e) => path.join(folder, e.name)).slice(0, 20);
}

async function gitStatus(id) {
  const workspace = allWorkspaces().find((w) => w.id.toLowerCase() === String(id).toLowerCase());
  const files = [], branches = [];
  for (const folder of workspace?.folders || []) {
    for (const repo of await reposOf(folder)) {
      const root = await text(repo, ['rev-parse', '--show-toplevel']);
      const out = await text(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']);
      if (root === null || out === null) continue;
      const id = path.resolve(repo);
      branches.push({ id, name: path.basename(repo), branch: await text(repo, ['rev-parse', '--abbrev-ref', 'HEAD']) || '' });
      const parts = out.split('\0');
      for (let i = 0; i < parts.length && files.length < 2000; i++) {
        if (!parts[i]) continue;
        const code = parts[i].slice(0, 2);
        if (/[RC]/.test(code)) i++; // 이름을 바꾼 것은 예전 이름이 한 칸 더 온다
        const kind = code === '??' ? 'U' : code.includes('D') ? 'D' : /[ARC]/.test(code) ? 'A' : 'M';
        const file = path.resolve(root, parts[i].slice(3));
        files.push({ path: file, kind, repo: id, dir: path.relative(id, path.dirname(file)) });
      }
    }
  }
  return { files, branches };
}

// 마지막 커밋의 내용. 새 파일이면 빈 글, 저장소가 아니면 null
async function gitHead(file) {
  const dir = path.dirname(file);
  const prefix = await text(dir, ['rev-parse', '--show-prefix']);
  if (prefix === null) return { text: null };
  const buffer = await git(dir, ['show', `HEAD:${prefix}${path.basename(file)}`]);
  if (!buffer) return { text: (await text(dir, ['check-ignore', '-q', path.basename(file)])) === null ? '' : null };
  const commit = await text(dir, ['rev-parse', '--short', 'HEAD']) || '';
  if (buffer.length > 1e6 || buffer.includes(0)) return { text: null };
  let decoded;
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { decoded = new TextDecoder('euc-kr').decode(buffer); }
  return { text: decoded.replace(/\r\n/g, '\n'), commit };
}

module.exports = { gitStatus, gitHead };
