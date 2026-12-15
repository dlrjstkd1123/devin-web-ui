// 이미 만들어진 DB MCP(index.js)의 접속 정보를 고친다. 손으로 만든 파일도 값만 바꿔 끼운다.
// 비밀번호는 화면으로 보내지 않는다. 비워 두면 파일에 있던 값을 그대로 쓴다.
const fs = require('fs');
const { createDbMcp } = require('.');

const UNSUPPORTED = '이 파일은 화면에서 고칠 수 없는 모양입니다. MCP 의 index.js 를 직접 고쳐 주세요.';
const LITERAL = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\`(?:\\.|[^\`\\$])*\`|\d+`;
// 괄호를 셀 때 문자열·주석 속 글자는 빼고 본다 (길이는 그대로)
const mask = (text) => text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (s) => ' '.repeat(s.length));

const unquote = (raw) => (/^\d/.test(raw) ? raw : raw.slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c));

// password 를 담고 있는 { ... } 에서 값이 글자/숫자로 적힌 항목을 찾는다
function findFields(text) {
  const code = mask(text);
  for (const hit of text.matchAll(/(?<=[{,\n])[ \t\r\n]*["']?password["']?\s*:/g)) {
    let open = -1;
    for (let i = hit.index - 1, depth = 0; i >= 0; i--) {
      if (code[i] === '}') depth++;
      else if (code[i] === '{') { if (!depth) { open = i; break; } depth--; }
    }
    let close = -1;
    for (let i = open + 1, depth = 0; open >= 0 && i < code.length; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') { if (!depth) { close = i; break; } depth--; }
    }
    if (close < 0) continue;
    const block = text.slice(open, close);
    const fields = {};
    const pattern = new RegExp(String.raw`(?<=[{,\n])([ \t\r\n]*["']?(host|port|user|password|database|connectString)["']?\s*:\s*)(${LITERAL})`, 'g');
    for (const m of block.matchAll(pattern)) {
      const start = open + m.index + m[1].length;
      fields[m[2]] = { start, end: start + m[3].length, raw: m[3], value: unquote(m[3]) };
    }
    if (fields.password) return fields;
  }
  return null;
}

// 접속 문자열에서 호스트·포트·DB 가 적힌 위치
function connectParts(text) {
  const spots = {};
  const grab = (key, pattern) => {
    const m = pattern.exec(text);
    if (m) spots[key] = { start: m.indices[1][0], end: m.indices[1][1], value: m[1] };
  };
  if (/\(\s*DESCRIPTION/i.test(text)) {
    grab('host', /HOST\s*=\s*([^)\s]+)/di);
    grab('port', /PORT\s*=\s*(\d+)/di);
    grab('database', /(?:SID|SERVICE_NAME)\s*=\s*([^)\s]+)/di);
    if (/SERVICE_NAME/i.test(text)) spots.idKind = 'SERVICE_NAME';
  } else {
    const m = /^(?:\/\/)?([^:/()\s]+):(\d+)([/:])([\w.$#-]+)$/d.exec(text);
    if (!m) return null;
    ['host', 'port', , 'database'].forEach((key, i) => { if (key) spots[key] = { start: m.indices[i + 1][0], end: m.indices[i + 1][1], value: m[i + 1] }; });
    if (m[3] === '/') spots.idKind = 'SERVICE_NAME';
  }
  return spots.host && spots.port && spots.database ? spots : null;
}

const splice = (text, changes) => changes.sort((a, b) => b.start - a.start).reduce((out, c) => out.slice(0, c.start) + c.text + out.slice(c.end), text);

function readDbMcp(configFiles, name) {
  let entry;
  for (const file of configFiles) {
    try { entry ||= JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).mcpServers?.[name]; } catch { /* 없거나 깨진 설정 파일은 건너뛴다 */ }
  }
  const file = (entry?.args || []).find((a) => typeof a === 'string' && /\.[cm]?js$/.test(a) && fs.existsSync(a));
  if (!file) throw new Error(UNSUPPORTED);
  const text = fs.readFileSync(file, 'utf8');
  const fields = findFields(text);
  if (!fields?.user) throw new Error(UNSUPPORTED);
  const type = fields.connectString ? 'oracle' : /from\s+["']pg["']|require\(["']pg["']\)/.test(text) ? 'postgresql' : /mysql2|mariadb/.test(text) ? 'mariadb' : '';
  const parts = type === 'oracle' ? connectParts(fields.connectString.value) : null;
  if (!type || (type === 'oracle' ? !parts : !(fields.host && fields.database))) throw new Error(UNSUPPORTED);
  const at = parts || fields;
  const libDir = unquote(text.match(/\blibDir\s*=\s*("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/)?.[1] || '""');
  return {
    file, text, fields, parts,
    info: { name, type, file, host: at.host.value, port: at.port?.value || '', user: fields.user.value, database: at.database.value },
    idKind: parts?.idKind || 'SID',
    libDir,
  };
}

// 새 값으로 접속되는지 먼저 확인하고, save 일 때만 파일을 고친다
async function editDbMcp(input, { configFiles, save = false, test = createDbMcp }) {
  const old = readDbMcp(configFiles, String(input.name));
  const text = (key) => String(input[key] ?? '').trim();
  const next = {
    host: text('host'), port: text('port') || old.info.port, user: text('user'), database: text('database'),
    password: String(input.password || '') || old.fields.password.value,
  };
  const result = await test(
    { ...next, type: old.info.type, name: 'check' + Date.now().toString(36), idKind: old.idKind, libDir: old.libDir },
    { configFile: configFiles[0], otherConfigs: configFiles.slice(1), testOnly: true },
  );
  if (!save) return result;

  const changes = [];
  const put = (field, value) => {
    if (!field || value === field.value) return;
    changes.push({ ...field, text: /^\d/.test(field.raw) ? String(Number(value)) : JSON.stringify(value) });
  };
  put(old.fields.user, next.user);
  put(old.fields.password, next.password);
  if (old.parts) {
    const connect = old.fields.connectString;
    const moved = ['host', 'port', 'database'].map((key) => ({ ...old.parts[key], text: next[key] }));
    put(connect, splice(connect.value, moved));
  } else {
    put(old.fields.host, next.host);
    put(old.fields.database, next.database);
    if (old.fields.port) put(old.fields.port, next.port);
    else if (next.port && next.port !== old.info.port) throw new Error(UNSUPPORTED);
  }
  if (changes.length) {
    const backup = old.file + '.devinui-backup';
    if (!fs.existsSync(backup)) fs.copyFileSync(old.file, backup);
    fs.writeFileSync(old.file, splice(old.text, changes));
  }
  return { ...result, name: old.info.name, changed: changes.length > 0 };
}

module.exports = { readDbMcp, editDbMcp };
