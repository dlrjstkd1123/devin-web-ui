// 서버 전체에서 쓰는 설정값
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..'); // 프로젝트 폴더
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 8787;

// Devin 실행 파일(devin.exe) 찾기. 위에서부터 먼저 찾은 것을 쓴다.
//  1) 직접 지정: 환경변수 DEVIN_BIN, 또는 이 폴더의 devin-path.txt (첫 줄에 devin.exe 전체 경로)
//  2) 따로 설치한 CLI  3) Devin IDE 에 들어 있는 CLI (설치 위치가 PC마다 달라 여러 곳을 본다)  4) PATH
const LOCAL = process.env.LOCALAPPDATA || '';
const triedDevin = [];
const exists = (file) => { if (!file) return false; triedDevin.push(file); return fs.existsSync(file); };
const subdirs = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; } };
const fromFile = () => { try { return fs.readFileSync(path.join(ROOT, 'devin-path.txt'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0].trim().replace(/^"|"$/g, ''); } catch { return ''; } };

// 실행 중인 Devin.exe / devin.exe 의 경로 (PowerShell 로 한 번 조회)
function runningDevin() {
  try {
    const out = require('child_process').execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='Devin.exe' OR Name='devin.exe'\" | ForEach-Object { $_.ExecutablePath }"], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return [...new Set(out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
  } catch { return []; }
}

function findDevin() {
  const direct = [process.env.DEVIN_BIN, fromFile()].find(exists);
  if (direct) return direct;
  const standalone = [path.join(LOCAL, 'devin', 'cli', 'bin', 'devin.exe'), path.join(process.env.APPDATA || '', 'devin', 'cli', 'bin', 'devin.exe'), path.join(os.homedir(), '.local', 'bin', 'devin.exe'), path.join(os.homedir(), '.devin', 'bin', 'devin.exe')].find(exists);
  if (standalone) return standalone;
  // 지금 켜져 있는 Devin IDE 안의 CLI (조회에 2초쯤 걸려서 위에서 못 찾았을 때만)
  const running = runningDevin();
  const active = running.filter((file) => /[\\/]extensions[\\/].*[\\/]devin\.exe$/i.test(file)).find(exists);
  if (active) return active;
  // IDE 설치 위치: 사용자 설치(LocalAppData\Programs) 또는 전체 설치(Program Files)
  const bases = [path.join(LOCAL, 'Programs'), process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((dir) => path.join(dir, 'Devin'));
  bases.push(...bases.map((dir) => path.join(dir, '_'))); // 일부 설치본은 한 겹 더 깊다 (Programs\Devin\_\resources\...)
  const home = os.homedir();
  for (const dir of [path.join(home, 'Desktop'), path.join(home, 'Downloads'), path.join(home, 'Documents')])
    for (const name of subdirs(dir)) if (/^devin/i.test(name)) bases.push(path.join(dir, name));
  // 지금 켜져 있는 Devin 프로그램의 위치가 가장 정확하다
  for (const exe of running) bases.unshift(path.dirname(exe));
  for (const base of bases) {
    const apps = path.join(base, 'resources', 'app', 'extensions');
    const found = [
      ...subdirs(apps).flatMap((name) => [path.join(apps, name, 'devin', 'bin', 'devin.exe'), path.join(apps, name, 'bin', 'devin.exe')]),
      path.join(base, 'resources', 'app', 'bin', 'devin.exe'),
      path.join(base, 'bin', 'devin.exe'),
    ].find(exists);
    if (found) return found;
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, 'devin.exe');
    if (exists(file)) return file;
  }
  return '';
}
// Devin 은 팀 플러그인(공통 스킬)을 받을 때 git 을 쓴다. 설치돼 있는데 PATH 에 없으면 공통 스킬이 통째로 빠지므로,
// 이 서버와 서버가 실행하는 Devin 에만 git 위치를 알려 준다 (Windows 설정은 바꾸지 않는다)
function addGitToPath() {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (dirs.some((dir) => fs.existsSync(path.join(dir, 'git.exe')))) return;
  const found = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], LOCAL && path.join(LOCAL, 'Programs')]
    .filter(Boolean).map((dir) => path.join(dir, 'Git', 'cmd')).find((dir) => fs.existsSync(path.join(dir, 'git.exe')));
  if (found) process.env.PATH = [...dirs, found].join(path.delimiter);
}
addGitToPath();
// 팀마다 다른 값은 저장소에 올리지 않는 team.json 에 둔다 (공통 스킬 이름 prefix 등)
function teamPrefix() {
  try { return String(JSON.parse(fs.readFileSync(path.join(ROOT, 'team.json'), 'utf8').replace(/^\uFEFF/, '')).prefix || '').replace(/[^\w-]/g, ''); } catch { return ''; }
}
const DEVIN_FOUND = findDevin();
const DEVIN = DEVIN_FOUND || 'devin';
// 못 찾았을 때 화면에 보여 줄 안내
const DEVIN_HELP = `Devin 실행 파일(devin.exe)을 찾지 못했습니다.\n확인한 곳:\n${[...new Set(triedDevin)].map((f) => '- ' + f).join('\n')}\n\n이 폴더(${ROOT})에 devin-path.txt 파일을 만들고, 첫 줄에 devin.exe 의 전체 경로를 적은 뒤 앱을 다시 켜 주세요.`;

// Devin IDE 에 들어 있는 부품 (터미널에 쓴다)
const IDE_MODULES = [DEVIN_FOUND.split(/[\\/]extensions[\\/]/i)[0] + path.sep + 'node_modules', ...[LOCAL && path.join(LOCAL, 'Programs'), process.env.ProgramFiles]
  .filter(Boolean)
  .map((base) => path.join(base, 'Devin', 'resources', 'app', 'node_modules'))]
  .find((dir) => fs.existsSync(dir)) || '';

const WORKSPACE_FILE = path.join(ROOT, 'workspaces.json');
const META = ['available_commands_update', 'config_option_update', 'current_mode_update', 'usage_update'];

module.exports = { ROOT, PUBLIC, PORT, DEVIN, DEVIN_FOUND, DEVIN_HELP, teamPrefix, IDE_MODULES, WORKSPACE_FILE, META };
