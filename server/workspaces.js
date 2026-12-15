// 워크스페이스: 목록, 추가, 폴더 선택 창
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { execFile } = require('child_process');
const { WORKSPACE_FILE } = require('./config');

const isDirectory = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };

// .code-workspace 는 주석과 끝 쉼표가 있을 수 있다. 문자열 안의 // 는 건드리지 않는다.
const parseJsonc = (text) => JSON.parse(text
  .replace(/^\uFEFF/, '')
  .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, str) => str || '')
  .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, (_, str) => str || ''));

// 폴더 하나 또는 .code-workspace 파일을 { id, name, folders } 로 바꾼다. 쓸 수 있는 폴더가 없으면 null.
function toWorkspace(target) {
  try {
    const id = path.resolve(target);
    if (isDirectory(id)) return { id, name: path.basename(id) || id, folders: [id] };
    if (!id.endsWith('.code-workspace')) return null;
    const folders = (parseJsonc(fs.readFileSync(id, 'utf8')).folders || [])
      .filter((f) => f.path)
      .map((f) => path.resolve(path.dirname(id), f.path))
      .filter(isDirectory);
    return folders.length ? { id, name: path.basename(id, '.code-workspace'), folders } : null;
  } catch {
    return null;
  }
}

// Devin IDE 에서 열었던 저장된 워크스페이스와 폴더 (최근에 쓴 것부터)
function ideWorkspaces() {
  const base = path.join(process.env.APPDATA || '', 'Devin', 'User', 'workspaceStorage');
  const found = [];
  for (const dir of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(base, dir, 'workspace.json'), 'utf8'));
      const uri = info.folder || info.workspace;
      // 저장하지 않은 임시 워크스페이스는 .code-workspace 파일이 아니어서 toWorkspace 에서 빠진다.
      const target = uri?.startsWith('file:') && fileURLToPath(uri);
      if (!target) continue;
      const state = path.join(base, dir, 'state.vscdb');
      found.push({ target, time: fs.existsSync(state) ? fs.statSync(state).mtimeMs : 0 });
    } catch {}
  }
  return found.sort((a, b) => b.time - a.time).map((f) => f.target);
}

// 이 UI 에서 직접 추가한 것
function addedWorkspaces() {
  try { return JSON.parse(fs.readFileSync(WORKSPACE_FILE, 'utf8')); } catch { return []; }
}

function allWorkspaces() {
  const seen = new Map();
  for (const target of [...addedWorkspaces(), ...ideWorkspaces()]) {
    const w = toWorkspace(target);
    if (w && !seen.has(w.id.toLowerCase())) seen.set(w.id.toLowerCase(), w);
  }
  return [...seen.values()];
}

function saveWorkspace(id) {
  const list = addedWorkspaces().filter((w) => w.toLowerCase() !== id.toLowerCase());
  fs.writeFileSync(WORKSPACE_FILE, JSON.stringify([id, ...list], null, 2));
}

// 브라우저는 고른 파일의 전체 경로를 알려주지 않으므로, 이 PC 에서 직접 Windows 선택 창을 띄운다.
const PICKERS = {
  file: [
    '$d = New-Object System.Windows.Forms.OpenFileDialog',
    "$d.Title = '워크스페이스 파일 선택'",
    "$d.Filter = 'Workspace (*.code-workspace)|*.code-workspace'",
    'if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($d.FileName) }',
  ],
  folder: [
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$d.Description = '워크스페이스로 추가할 폴더 선택'",
    'if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($d.SelectedPath) }',
  ],
};
let picking = false;

function pickPath(kind) {
  if (picking) return Promise.reject(new Error('선택 창이 이미 열려 있습니다. 작업 표시줄을 확인해 주세요.'));
  picking = true;
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }', // 브라우저 뒤에 숨지 않게
    ...PICKERS[kind === 'folder' ? 'folder' : 'file'],
  ].join('; ');
  return new Promise((resolve, reject) => {
    execFile('powershell', ['-NoProfile', '-STA', '-Command', script], { encoding: 'utf8' }, (error, out) => {
      picking = false;
      if (error) reject(new Error('선택 창을 열지 못했습니다. ' + error.message.split('\n')[0]));
      else resolve(out.trim());
    });
  });
}

// 파일은 있는데 쓸 수 없는 이유
function missingReason(file) {
  try {
    const paths = (parseJsonc(fs.readFileSync(file, 'utf8')).folders || []).filter((f) => f.path).map((f) => path.resolve(path.dirname(file), f.path));
    return `워크스페이스 파일은 읽었지만, 안에 적힌 폴더가 하나도 없습니다. 파일을 옮겼다면 안의 경로가 맞지 않을 수 있습니다. 찾아본 위치: ` + (paths.join(' , ') || '(폴더 항목 없음)');
  } catch (error) {
    return '워크스페이스 파일의 내용을 해석하지 못했습니다: ' + error.message;
  }
}

function workspaceOf(target) {
  const w = target && toWorkspace(target);
  if (!w && target?.endsWith('.code-workspace') && fs.existsSync(target)) throw new Error(missingReason(target));
  if (!w) throw new Error('폴더나 워크스페이스 파일을 찾을 수 없습니다: ' + (target || ''));
  return w;
}

module.exports = { isDirectory, parseJsonc, toWorkspace, allWorkspaces, saveWorkspace, pickPath, workspaceOf };
