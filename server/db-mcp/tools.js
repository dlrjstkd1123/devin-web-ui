// 없는 도구(Node.js, Oracle Instant Client) 자동 설치와 명령 실행
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createHash } = require('crypto');

// ---------- 없는 도구 자동 설치 ----------
// 공식 사이트에서만 받는다. Node 는 공개된 SHA-256 으로 확인한다.
const SOURCES = {
  node: {
    name: 'node-v24.21.0-win-x64',
    url: 'https://nodejs.org/dist/v24.21.0/node-v24.21.0-win-x64.zip',
    sha256: '158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541',
  },
  oracle: {
    name: 'instantclient_19_30',
    url: 'https://download.oracle.com/otn_software/nt/instantclient/1930000/instantclient-basic-windows.x64-19.30.0.0.0dbru.zip',
  },
};
const system32 = (exe) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe);
const toolsDir = () => path.join(process.env.LOCALAPPDATA || os.homedir(), 'devin-ui');

// zip 을 받아 base 아래 source.name 폴더로 푼다. 중간에 끊기면 흔적을 남기지 않는다.
async function fetchZip(source, base) {
  const target = path.join(base, source.name);
  fs.mkdirSync(base, { recursive: true });
  const temp = fs.mkdtempSync(path.join(base, '.download-'));
  try {
    const zip = path.join(temp, 'file.zip');
    const got = await run(system32('curl.exe'), ['-fsSL', '--retry', '2', '-o', zip, source.url], temp, 600000);
    if (!got.ok) throw new Error(`내려받지 못했습니다. 인터넷 연결을 확인해 주세요: ${source.url}`);
    if (source.sha256 && createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== source.sha256) {
      throw new Error(`내려받은 파일이 원본과 달라 중단했습니다: ${source.url}`);
    }
    const unzip = await run(system32('tar.exe'), ['-xf', zip, '-C', temp], temp, 300000);
    if (!unzip.ok || !fs.existsSync(path.join(temp, source.name))) throw new Error('압축을 풀지 못했습니다. ' + unzip.err.slice(-200));
    fs.rmSync(target, { recursive: true, force: true }); // 덜 풀린 이전 폴더
    fs.renameSync(path.join(temp, source.name), target);
    return target;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const npmOf = (node) => path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js');

// PC 에 설치된 Node 18 이상을 쓰고, 없으면 내 계정 폴더에 따로 받는다 (관리자 권한 불필요)
async function ensureNode(tools, source) {
  const found = await run('node', ['-p', 'process.execPath + "|" + process.versions.node'], undefined, 10000);
  const [exe, version] = found.out.trim().split('|');
  if (found.ok && Number.parseInt(version, 10) >= 18 && fs.existsSync(npmOf(exe))) return { node: exe, installed: false };
  const own = path.join(tools, source.name, 'node.exe');
  if (fs.existsSync(own) && fs.existsSync(npmOf(own))) return { node: own, installed: false };
  return { node: path.join(await fetchZip(source, tools), 'node.exe'), installed: true };
}

const run = (command, args, cwd, timeout) =>
  new Promise((resolve) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // 따로 받은 Node 도 설치 스크립트에서 찾을 수 있게 한다
    if (path.isAbsolute(command) && path.basename(command).toLowerCase() === 'node.exe') {
      const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'Path';
      env[key] = path.dirname(command) + path.delimiter + (env[key] || '');
    }
    execFile(command, args, { cwd, timeout, env, windowsHide: true, maxBuffer: 4e6 },
      (error, out = '', err = '') => resolve({ ok: !error, out, err: err || error?.message || '', timedOut: error?.killed }));
  });

module.exports = { SOURCES, toolsDir, fetchZip, npmOf, ensureNode, run };
