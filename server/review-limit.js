// 리뷰 횟수 제한: 설정값 저장, hook 등록, Devin 에게 넘길 환경값
const fs = require('fs');
const os = require('os');
const path = require('path');
const { configFile, readConfig } = require('./subagents');

const dir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'devin-ui');
const settings = path.join(dir, 'review.json');

function reviewState() {
  try {
    return { limit: JSON.parse(fs.readFileSync(settings, 'utf8')).limit ?? 1 };
  } catch {
    return { limit: 1 };
  }
}

function setReviewLimit(limit) {
  const value = [0, 1, 2].includes(Number(limit)) ? Number(limit) : 1;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ limit: value }));
  return { limit: value };
}

// hook 명령은 sh 로 실행된다. DEVINUI_HOOK 이 없으면(IDE, 터미널) 아무것도 하지 않는다
const COMMAND = '[ -z "$DEVINUI_HOOK" ] || ELECTRON_RUN_AS_NODE=1 "$DEVINUI_NODE" "$DEVINUI_HOOK"';

// 사용자 설정에 hook 을 한 번만 넣는다. 원래 있던 hook 은 그대로 둔다
function installHook() {
  try {
    const config = readConfig();
    if (JSON.stringify(config.hooks || {}).includes('DEVINUI_HOOK')) return;
    const entry = { matcher: '^(run_subagent|edit|write)$', hooks: [{ type: 'command', command: COMMAND, timeout: 15 }] };
    config.hooks = { ...config.hooks, PreToolUse: [...(config.hooks?.PreToolUse || []), entry] };
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  } catch (error) {
    console.error('리뷰 횟수 제한을 켜지 못했습니다. ' + error.message);
  }
}

const hookEnv = () => ({ DEVINUI_HOOK: path.join(__dirname, 'review-hook.js'), DEVINUI_NODE: process.execPath, DEVINUI_DIR: dir });

module.exports = { reviewState, setReviewLimit, installHook, hookEnv };
