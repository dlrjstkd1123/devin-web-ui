// DB MCP 생성: 사내 매뉴얼의 구조(C:\mcp-<종류>-<이름>\index.js)대로 만들고,
// 접속이 확인된 뒤에만 %APPDATA%\devin\mcp_config.json 에 등록한다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TYPES, templates } = require('./templates');
const { SOURCES, toolsDir, fetchZip, npmOf, ensureNode, run } = require('./tools');

// ---------- 입력 확인 ----------
function instantClients(root) {
  try {
    return fs.readdirSync(root).filter((n) => /^instantclient/i.test(n)).sort().reverse()
      .map((n) => path.join(root, n)).filter((dir) => fs.existsSync(path.join(dir, 'oci.dll')));
  } catch { return []; }
}

function check(input, oracleRoot) {
  const text = (key) => String(input[key] ?? '').trim();
  const must = (ok, message) => { if (!ok) throw new Error(message); };
  const type = TYPES[text('type')];
  must(type, 'DB 종류를 골라 주세요.');
  const o = {
    type: text('type'), name: text('name'), host: text('host'), port: Number(text('port') || type.port),
    user: text('user'), password: String(input.password ?? ''), database: text('database'),
    schema: text('schema') || 'public', idKind: input.idKind === 'SERVICE_NAME' ? 'SERVICE_NAME' : 'SID',
    libDir: text('libDir'), allowWrite: input.allowWrite === true,
  };
  must(/^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/.test(o.name), '이름은 영문·숫자·-·_ 30자까지 쓸 수 있습니다.');
  must(/^[A-Za-z0-9._-]+$/.test(o.host), 'IP(호스트)를 확인해 주세요.');
  must(Number.isInteger(o.port) && o.port > 0 && o.port < 65536, '포트를 확인해 주세요.');
  must(o.user && !/[\x00-\x1f]/.test(o.user), '사용자를 입력해 주세요.');
  must(o.password, '비밀번호를 입력해 주세요.');
  must(/^[A-Za-z0-9_$#.-]+$/.test(o.database), o.type === 'oracle' ? 'SID(서비스명)를 확인해 주세요.' : 'DB 이름을 확인해 주세요.');
  must(/^[A-Za-z0-9_$]+$/.test(o.schema), '스키마 이름을 확인해 주세요.');
  if (o.type === 'oracle') {
    o.libDir ||= instantClients(oracleRoot)[0] || '';
    must(!o.libDir || fs.existsSync(path.join(o.libDir, 'oci.dll')), 'Instant Client 폴더에 oci.dll 이 없습니다.');
  }
  o.server = `${type.prefix}-${o.name}`;
  return { o, type };
}

// ---------- 생성 ----------

function readConfig(file) {
  if (!fs.existsSync(file)) return { mcpServers: {} };
  try {
    const config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    config.mcpServers ||= {};
    return config;
  } catch {
    throw new Error(`설정 파일을 읽을 수 없어 중단했습니다: ${file}`);
  }
}

let working = false;
async function createDbMcp(input, { baseDir = 'C:\\', configFile, otherConfigs = [], testOnly = false, tools = toolsDir(), oracleRoot = 'C:\\oracle-mcp-client', sources = SOURCES } = {}) {
  const { o, type } = check(input, oracleRoot);
  if (working) throw new Error('다른 MCP 를 만드는 중입니다. 잠시 뒤 다시 눌러 주세요.');
  working = true;
  let dir = path.join(baseDir, `mcp-${type.folder}-${o.name}`);
  const installed = [];
  let created = false;
  try {
    for (const file of [configFile, ...otherConfigs]) {
      if (Object.hasOwn(readConfig(file).mcpServers, o.server)) throw new Error(`'${o.server}' 는 이미 등록돼 있습니다. 다른 이름을 써 주세요.`);
    }
    if (fs.existsSync(dir)) throw new Error(`폴더가 이미 있습니다: ${dir}. 다른 이름을 써 주세요.`);
    const runtime = await ensureNode(tools, sources.node);
    const { node } = runtime;
    if (runtime.installed) installed.push('Node.js');

    // 연결 확인만 할 때는 임시 폴더에서 해 보고 지운다 (등록하지 않는다)
    if (testOnly) {
      fs.mkdirSync(tools, { recursive: true });
      dir = fs.mkdtempSync(path.join(tools, 'check-'));
    }
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (error) {
      if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
      dir = path.join(os.homedir(), path.basename(dir)); // C:\\ 에 만들 권한이 없는 PC
      if (fs.existsSync(dir)) throw new Error(`폴더가 이미 있습니다: ${dir}. 다른 이름을 써 주세요.`);
      fs.mkdirSync(dir, { recursive: true });
    }
    created = true;
    const pkg = { name: `mcp-${type.folder}-${o.name}`.toLowerCase(), version: '1.0.0', type: 'module', main: 'index.js', dependencies: type.deps };
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'index.js'), templates[o.type](o));

    const install = await run(node, [npmOf(node), 'install', '--no-audit', '--no-fund'], dir, 300000);
    if (!install.ok) throw new Error('필요한 모듈 설치에 실패했습니다. (npm install) ' + install.err.slice(-300));

    let test = await run(node, ['index.js', '--test'], dir, 40000);
    // 구버전 Oracle 은 Thin 모드로 못 붙으므로, Instant Client 를 받아 Thick 모드로 다시 접속한다
    if (!test.ok && o.type === 'oracle' && !o.libDir && /NJS-138|NJS-116|Thin mode/i.test(test.err)) {
      o.libDir = await fetchZip(sources.oracle, oracleRoot);
      installed.push('Oracle Instant Client');
      fs.writeFileSync(path.join(dir, 'index.js'), templates.oracle(o));
      test = await run(node, ['index.js', '--test'], dir, 40000);
    }
    if (!test.ok) {
      const reason = test.timedOut ? '응답이 없습니다. IP·포트·방화벽을 확인해 주세요.' : test.err.trim().slice(-400);
      const hint = /DPI-1047/.test(reason) ? ' Microsoft Visual C++ 재배포 패키지를 설치해 주세요: https://aka.ms/vs/17/release/vc_redist.x64.exe' : '';
      throw new Error('DB 에 접속하지 못했습니다. ' + reason + hint);
    }

    const tables = Number(test.out.match(/OK (\d+)/)?.[1] || 0);
    if (testOnly) {
      fs.rmSync(dir, { recursive: true, force: true });
      return { name: o.server, installed, tables };
    }

    const config = readConfig(configFile);
    config.mcpServers[o.server] = { command: node, args: [path.join(dir, 'index.js')], env: {} };
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    const backup = configFile + '.devinui-backup';
    if (fs.existsSync(configFile) && !fs.existsSync(backup)) fs.copyFileSync(configFile, backup);
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
    return { name: o.server, folder: dir, installed, tables };
  } catch (error) {
    if (created) fs.rmSync(dir, { recursive: true, force: true }); // 이번에 만든 폴더만 지운다
    throw error;
  } finally {
    working = false;
  }
}

module.exports = { createDbMcp };
