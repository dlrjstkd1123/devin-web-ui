// 서브에이전트 켜기/끄기: Devin 사용자 설정의 subagents_enabled. 켜 둔 대화에도 바로 적용된다
const fs = require('fs');
const os = require('os');
const path = require('path');

const file = process.platform === 'win32' && process.env.APPDATA
  ? path.join(process.env.APPDATA, 'Devin', 'config.json')
  : path.join(os.homedir(), '.config', 'devin', 'config.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    // 읽지 못한 설정을 덮어쓰면 다른 설정이 사라지므로 여기서 멈춘다
    throw new Error('Devin 설정 파일(config.json)을 읽지 못해 바꾸지 않았습니다.');
  }
}

const subagentsState = () => {
  try {
    return { on: readConfig().subagents_enabled !== false };
  } catch {
    return { on: true };
  }
};

function setSubagents(on) {
  const config = { ...readConfig(), subagents_enabled: Boolean(on) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return { on: config.subagents_enabled };
}

module.exports = { subagentsState, setSubagents, configFile: file, readConfig };
