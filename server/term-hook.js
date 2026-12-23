// Claude Code 의 SessionStart 훅: 터미널이 지금 어떤 대화를 열었는지 적어 둔다.
// 터미널 안에서 /resume 으로 다른 대화로 바꿔도 시작 신호가 다시 오므로, 말을 하기 전에도 알 수 있다.
const fs = require('fs');
const os = require('os');
const path = require('path');

let input = '';
process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => {
  try {
    const event = JSON.parse(input);
    const id = process.env.DEVIN_UI_TERM;
    if (!id || !/^[\w-]+$/.test(id) || !event.session_id) return;
    const dir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'devin-ui', 'term');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ sessionId: event.session_id, at: Date.now() }));
  } catch {}
});
