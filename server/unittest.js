// 단위테스트 자동화: playwright-unit-test-automation 스킬을 대화로 돌린다.
// 먼저 테스트 항목 문서만 만들게 해서 화면에서 검토하고, 항목표만 바탕화면으로 내려받을 수도 있다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SKILL = 'playwright-unit-test-automation';
const STORE = path.join(process.env.LOCALAPPDATA || os.homedir(), 'devin-ui', 'unittest');

function skillDir() {
  const appData = process.env.APPDATA || path.join(os.homedir(), '.config');
  const found = [];
  const add = (dir) => { if (fs.existsSync(path.join(dir, 'SKILL.md'))) found.push(dir); };
  const list = (dir) => { try { return fs.readdirSync(dir).map((n) => path.join(dir, n)); } catch { return []; } };
  for (const plugin of list(path.join(appData, 'devin', 'cli', 'plugins', 'cache')))
    for (const version of list(plugin)) add(path.join(version, 'skills', SKILL));
  add(path.join(appData, 'devin', 'skills', SKILL));
  return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

const newRun = () => {
  const run = crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(path.join(STORE, run), { recursive: true });
  return run;
};
const itemsFile = (run) => path.join(STORE, String(run).replace(/[^\w]/g, ''), 'items.md');

const clip = (v, max) => String(v || '').trim().slice(0, max);

// 항목 문서만 만들게 하는 요청. 실행·브라우저·Excel 은 하지 않는다 (스킬의 '항목만' 요청)
function buildPrompt({ full, target, note, url, run }) {
  return [
    `/${full} 스킬을 사용해서 테스트 항목 문서만 작성해 줘. 항목만 요청이라 브라우저 실행, Playwright 테스트, Excel 생성은 하지 마. 무료 모델 전환 안내도 필요 없어.`,
    '',
    `- 테스트 대상 메뉴/화면: ${clip(target, 300)}`,
    url ? `- 테스트 사이트: ${clip(url, 300)}` : '',
    note ? `- 추가 설명: ${clip(note, 2000)}` : '',
    '',
    '[작업 범위]',
    '- 프로젝트 소스 코드만 읽어서 기능을 뽑아 줘. DB 조회(DB MCP), 웹 접속, 코드 수정은 하지 마. 대상 화면과 직접 연결된 파일(화면 컴포넌트, 그 화면이 부르는 API·Controller·Service·Mapper)만 읽고, 프로젝트 전체를 훑지 마. 화면을 빨리 못 찾으면 가장 가까운 후보로 진행하고, 어떤 파일을 근거로 했는지 항목에 반영해 줘. 질문하지 말고 끝까지 작성해 줘.',
    '',
    '[저장 방법]',
    `- 항목 문서는 마크다운으로 다음 파일에 저장해 줘: ${itemsFile(run)}`,
    '- 역할(관리자/사용자 등)이 여러 개면 파일을 나누지 말고 이 파일 안에서 `## 역할명` 제목 아래에 각각 `| 번호 | 화면명 | 점검사항 |` 표를 넣어 줘. 역할이 하나면 `## 전체` 아래에 표 하나만 넣어 줘.',
    '- 파일에는 표만 넣고, 저장한 뒤 파일 경로만 짧게 알려 줘. 검토 승인 요청 문구는 쓰지 마.',
  ].filter((l) => l !== '').join('\n');
}

// 마크다운 표 → [{ role, no, screen, check }]
function parseItems(text) {
  const items = [];
  let role = '전체';
  for (const line of String(text).split(/\r?\n/)) {
    const head = /^#{1,4}\s*(.+?)\s*$/.exec(line);
    if (head) { role = head[1].replace(/^\d+[.)]\s*/, '').slice(0, 40); continue; }
    if (!line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.length < 3 || /^[-:\s]+$/.test(cells[0] + cells[1]) || cells[0] === '번호') continue;
    items.push({ role, no: cells[0], screen: cells[1], check: cells.slice(2).join(' | ') });
  }
  return items;
}

function readItems(run) {
  try {
    const items = parseItems(fs.readFileSync(itemsFile(run), 'utf8'));
    return items.length ? items : null;
  } catch { return null; }
}

// 편집한 항목표를 바탕화면에 엑셀(+마크다운)로 내려 준다
function exportItems({ items, name }) {
  const clean = (Array.isArray(items) ? items : []).slice(0, 2000).map((i) => ({ role: clip(i.role, 40) || '전체', screen: clip(i.screen, 200), check: clip(i.check, 1000) })).filter((i) => i.check);
  if (!clean.length) return Promise.reject(new Error('내려받을 항목이 없습니다.'));
  const dir = skillDir();
  if (!dir) return Promise.reject(new Error(`${SKILL} 스킬이 없습니다. 팀 플러그인을 설치해 주세요.`));
  return new Promise((resolve, reject) => {
    const child = execFile('python', ['-I', path.join(__dirname, 'ut_export.py'), dir], { env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }, timeout: 60000, windowsHide: true }, (error, out, err) => {
      if (error && !out) return reject(new Error(error.code === 'ENOENT' ? 'Python 을 찾을 수 없습니다.' : (err || error.message).trim().split('\n').at(-1)));
      try {
        const result = JSON.parse(String(out).trim().split('\n').at(-1));
        if (result.error) return reject(new Error(result.error));
        for (const f of result.files) made.add(path.resolve(f));
        resolve(result);
      } catch { reject(new Error('파일을 만들지 못했습니다.')); }
    });
    child.stdin.end(JSON.stringify({ items: clean, name: clip(name, 60) }));
  });
}

const made = new Set();
const known = (file) => {
  const target = path.resolve(String(file || ''));
  if (!made.has(target) || !fs.existsSync(target)) throw new Error('파일을 찾을 수 없습니다.');
  return target;
};
const reveal = ({ file }) => void execFile('explorer.exe', [`/select,${known(file)}`], () => {});
const open = ({ file }) => void execFile('cmd.exe', ['/c', 'start', '""', known(file)], { windowsHide: true }, () => {});

module.exports = { SKILL, skillDir, newRun, buildPrompt, readItems, exportItems, reveal, open };
