// 프롬프트에 끌어다 놓은 파일의 진짜 경로 찾기.
// 브라우저는 끌어온 파일의 이름·크기·수정 시각만 알려 준다. 이 컴퓨터에서 그 셋이 똑같은 파일을 찾아 경로를 돌려준다.
// (파일을 복사하지 않는다. 에이전트가 원래 있는 그 경로를 그대로 읽는다)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { workspaceOf } = require('./workspaces');

const SKIP = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information', 'windows', 'program files', 'program files (x86)', 'programdata', 'appdata', '.gradle', '.m2', '.npm', '.cache', '$windows.~bt', 'recovery']);
const BUDGET_MS = 12000;
const found = new Map(); // 같은 파일을 다시 끌어오면 바로 답한다

// 한 폴더 아래를 깊이 우선으로 훑는다. 시간이 다 되면 멈춘다
async function scan(root, match, until) {
  const stack = [root];
  while (stack.length && Date.now() < until.at) {
    const dir = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP.has(e.name.toLowerCase())) stack.push(path.join(dir, e.name)); }
      else if (e.isFile() && e.name.toLowerCase() === match.name) {
        const file = path.join(dir, e.name);
        try {
          const st = await fs.promises.stat(file);
          if (st.size === match.size && (!match.mtime || Math.abs(st.mtimeMs - match.mtime) < 2000)) return file;
        } catch {}
      }
    }
  }
  return null;
}

function roots(ws) {
  const home = os.homedir();
  const list = [];
  // 끌어오는 곳은 대개 다운로드·바탕화면·문서이므로 그곳부터 찾는다
  for (const d of ['Downloads', 'Desktop', 'Documents']) list.push(path.join(home, d));
  try { for (const n of fs.readdirSync(home)) if (/^onedrive/i.test(n)) list.push(path.join(home, n)); } catch {}
  try { list.push(...workspaceOf(ws).folders); } catch {}
  for (const d of ['Pictures', 'Videos', 'Music']) list.push(path.join(home, d));
  list.push(home);
  for (let c = 67; c <= 90; c++) { const root = String.fromCharCode(c) + ':\\'; if (fs.existsSync(root)) list.push(root); } // 마지막에 다른 드라이브까지
  return [...new Set(list.filter((d) => d && fs.existsSync(d)))];
}

async function locate(ws, name, size, mtime) {
  const base = path.basename(String(name));
  const match = { name: base.toLowerCase(), size: Number(size), mtime: Number(mtime) || 0 };
  const key = [match.name, match.size, match.mtime].join('|');
  const old = found.get(key);
  if (old && fs.existsSync(old)) return { path: old };
  const until = { at: Date.now() + BUDGET_MS };
  for (const root of roots(ws)) {
    const hit = await scan(root, match, until);
    if (hit) { found.set(key, hit); return { path: hit }; }
    if (Date.now() >= until.at) break;
  }
  return { path: null };
}

// 탐색기에서 복사(Ctrl+C)해 둔 파일의 경로. 클립보드에는 진짜 경로가 들어 있다
function clipboardFiles() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }'], { windowsHide: true, timeout: 8000 }, (error, out) => {
      resolve(error ? [] : String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    });
  });
}

module.exports = { locate, clipboardFiles };
