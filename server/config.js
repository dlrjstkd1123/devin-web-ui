// 서버 전체에서 쓰는 설정값
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'); // 프로젝트 폴더
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 8787;

// 따로 설치한 CLI 를 먼저 쓰고, 없으면 Devin IDE 에 들어 있는 CLI 를 쓴다.
const LOCAL = process.env.LOCALAPPDATA || '';
const DEVIN = [
  process.env.DEVIN_BIN,
  path.join(LOCAL, 'devin', 'cli', 'bin', 'devin.exe'),
  path.join(LOCAL, 'Programs', 'Devin', 'resources', 'app', 'extensions', 'windsurf', 'devin', 'bin', 'devin.exe'),
].find((file) => file && fs.existsSync(file)) || 'devin';

// Devin IDE 에 들어 있는 부품 (터미널에 쓴다)
const IDE_MODULES = [LOCAL && path.join(LOCAL, 'Programs'), process.env.ProgramFiles]
  .filter(Boolean)
  .map((base) => path.join(base, 'Devin', 'resources', 'app', 'node_modules'))
  .find((dir) => fs.existsSync(dir)) || '';

const WORKSPACE_FILE = path.join(ROOT, 'workspaces.json');
const META = ['available_commands_update', 'config_option_update', 'current_mode_update', 'usage_update'];

module.exports = { ROOT, PUBLIC, PORT, DEVIN, IDE_MODULES, WORKSPACE_FILE, META };
