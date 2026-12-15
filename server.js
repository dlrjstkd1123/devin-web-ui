// Devin UI: 브라우저 <-> 이 서버 <-> `devin acp` (JSON-RPC over stdio)
// Devin 프로세스는 하나만 띄우고 그 안에서 대화(세션)를 여러 개 연다. MCP 도 한 벌만 뜬다.
//
//   server/   서버 (hub: Devin 연결, sessions: 대화, http: 주소, actions: 화면 요청, db-mcp: DB MCP 생성)
//   public/   화면 (index.html, css/, js/)
const { execFile } = require('child_process');

// start.cmd 가 IDE 내장 Node 로 실행할 때 쓰는 변수. 자식 프로세스(MCP 등)에는 넘기지 않는다.
delete process.env.ELECTRON_RUN_AS_NODE;

const { PORT } = require('./server/config');
const { state } = require('./server/state');
const { server } = require('./server/http');
const { updatePlugins } = require('./server/hub');
const { closeAllTerminals } = require('./server/terminal');
const { watchMcpConfig } = require('./server/watch');

process.on('exit', () => { state.hub?.proc.kill(); closeAllTerminals(); });
process.on('SIGINT', () => process.exit());
// 서버가 실제로 켜진 뒤에만 브라우저를 연다 (start.cmd 에서 OPEN_BROWSER=1)
const openBrowser = () => { if (process.env.OPEN_BROWSER) execFile('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}`]); };
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.log(`이미 켜져 있습니다: http://127.0.0.1:${PORT}`);
  openBrowser();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Devin UI: http://127.0.0.1:${PORT}`);
  updatePlugins();
  watchMcpConfig();
  openBrowser();
});
