// MCP 설정 파일이 바뀌면(화면에서든 다른 편집기에서든) MCP 를 다시 불러온다
const fs = require('fs');
const os = require('os');
const { state } = require('./state');
const { mcpFiles, showConfiguredMcp } = require('./mcp');
const { scheduleReload } = require('./sessions');

const read = (file) => { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };

function watchMcpConfig() {
  for (const file of mcpFiles(os.homedir()).slice(0, 2)) {
    let last = read(file);
    // 편집기마다 저장 방식이 달라, 알림 대신 1초마다 확인한다
    fs.watchFile(file, { interval: 1000 }, () => {
      const text = read(file);
      if (text === last) return;
      try { JSON.parse(text); } catch { return; } // 쓰는 중이거나 형식이 깨진 상태는 건너뛴다
      last = text;
      showConfiguredMcp(state.cwd || os.homedir());
      scheduleReload();
    });
  }
}

module.exports = { watchMcpConfig };
