// MCP 목록, 켜고 끄기, 연결 상태
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { DEVIN } = require('./config');
const { emitGlobal, broadcast } = require('./events');
const { state } = require('./state');

// 등록된 MCP 전체 목록. 명령어와 환경변수는 화면으로 보내지 않고 이름과 설정 파일 위치만 뽑는다.
function parseMcpList(out) {
  const list = [];
  for (const line of out.split(/\r?\n/)) {
    const name = line.match(/^\s*([•✗])\s+(\S+)/);
    const source = line.match(/^\s*Source:\s*(.+)$/);
    if (name) list.push({ name: name[2], source: '', disabled: name[1] === '✗' });
    else if (source && list.length) list[list.length - 1].source = source[1].trim();
  }
  return list;
}

// 설정에서 지운 MCP 는 기억해 둔 것과 화면에서도 뺀다
function dropMissing(names) {
  for (const [key, event] of state.hub?.globals || []) if ((event.type === 'mcp' || event.type === 'mcp_config') && !names.includes(event.name)) state.hub.globals.delete(key);
  broadcast({ type: 'mcp_list', names });
}

function showConfiguredMcp(cwd) {
  execFile(DEVIN, ['mcp', 'list'], { cwd, maxBuffer: 4e6 }, (error, out = '') => {
    if (error) return;
    const list = parseMcpList(out);
    dropMissing(list.map((server) => server.name));
    for (const server of list) emitGlobal({ type: 'mcp_config', ...server });
  });
}

// 대화를 열기 전에도 스킬 목록을 보여 주기 위해 CLI 에 물어본다. 대화가 열리면 Devin 이 보내 주는 목록이 대신한다
function showSkills(cwd) {
  execFile(DEVIN, ['skills', 'list'], { cwd, maxBuffer: 4e6 }, (error, out = '') => {
    if (error) return;
    const list = [...out.matchAll(/^\s*\/(\S+)\s+\[[^\]]*\]\s+\(.*?\)\s+-\s+(.*)$/gm)].map(([, name, description]) => ({ name, description: description.trim() }));
    emitGlobal({ type: 'skills', list });
  });
}

// MCP 가 등록될 수 있는 설정 파일들
const mcpFiles = (cwd) => [
  path.join(process.env.APPDATA || '', 'Devin', 'mcp_config.json'),
  path.join(process.env.USERPROFILE || '', '.codeium', 'windsurf', 'mcp_config.json'),
  path.join(cwd, '.devin', 'mcp_config.json'),
  path.join(cwd, '.devin', 'mcp_config.local.json'),
];

// Devin 의 끄기 방식과 같이 서버 항목에 "disabled": true 를 넣거나 뺀다.
// 모든 파일을 먼저 읽어 보고, 하나라도 해석할 수 없으면 아무것도 쓰지 않는다.
function setMcpDisabled(files, name, disabled) {
  const changes = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (!config.mcpServers || !Object.hasOwn(config.mcpServers, name)) continue;
    if (disabled) config.mcpServers[name].disabled = true;
    else delete config.mcpServers[name].disabled;
    changes.push({ file, text: JSON.stringify(config, null, 2) + '\n' });
  }
  if (!changes.length) throw new Error(`설정 파일에서 '${name}' 을 찾지 못했습니다.`);
  for (const { file, text } of changes) {
    const backup = file + '.devinui-backup';
    if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
    fs.writeFileSync(file, text);
  }
}

// Devin의 MCP 로그 메시지에서 서버별 연결 상태를 뽑는다.
function trackMcp(h, { channel, message = '', level }) {
  if (!channel?.startsWith('MCP: ')) return;
  const name = channel.slice(5);
  // 호출이 실패해 끊긴 서버는, '다시 접속 성공' 로그만으로는 살아난 것으로 치지 않는다
  if (h.lost.has(name)) return;
  let status;
  if (message.includes('connected successfully')) status = 'connected';
  else if (message.startsWith('Connecting to MCP server')) status = 'connecting';
  else if (level === 'error' && h.mcp.get(name) !== 'connected') status = 'failed';
  if (!status || h.mcp.get(name) === status) return;
  h.mcp.set(name, status);
  emitGlobal({ type: 'mcp', name, status, message: status === 'failed' ? message : '' });
}

// 접속 로그보다 실제 도구 호출 결과가 정확하다. 연결이 끊겨 실패하면 빨간 점, 다시 성공하면 초록 점
function trackMcpCall(h, update) {
  if (update?.sessionUpdate !== 'tool_call_update') return;
  const lost = update.status === 'failed' && /Failed to connect to MCP server '([^']+)'/.exec(JSON.stringify(update.content || ''))?.[1];
  const worked = update.status === 'completed' && /^mcp__(.+?)__/.exec(update._meta?.['cognition.ai/inferenceToolName'] || '')?.[1];
  if (lost) h.lost.add(lost);
  else if (!worked || !h.lost.delete(worked)) return;
  const name = lost || worked;
  const status = lost ? 'failed' : 'connected';
  if (h.mcp.get(name) === status) return;
  h.mcp.set(name, status);
  emitGlobal({ type: 'mcp', name, status, message: lost ? '연결이 끊겼습니다. Devin 을 다시 연결해 주세요.' : '' });
}

// 화면의 '설정파일 열기' 로 열고 고치는 파일. DB MCP 생성도 여기에 등록한다.
const userMcpFile = () => mcpFiles(os.homedir())[0];

module.exports = { showSkills, showConfiguredMcp, userMcpFile, mcpFiles, setMcpDisabled, trackMcp, trackMcpCall };
