// DB 종류별 설정과, 만들어지는 index.js 의 내용

const TYPES = {
  mariadb: { prefix: 'mariadb', folder: 'mysql', port: 3306, deps: { '@modelcontextprotocol/sdk': '^1.25.3', mysql2: '^3.16.2' } },
  oracle: { prefix: 'oracle', folder: 'oracle', port: 1521, deps: { '@modelcontextprotocol/sdk': '^1.25.3', oracledb: '^6.5.1' } },
  postgresql: { prefix: 'postgresql', folder: 'postgresql', port: 5432, deps: { '@modelcontextprotocol/sdk': '^1.25.3', pg: '^8.13.1' } },
};

// ---------- 만들어지는 index.js ----------
const header = (title) => `#!/usr/bin/env node
// Devin UI 가 만든 ${title} MCP 서버. 접속 정보를 바꾸려면 아래 dbConfig 를 고친다.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
`;

// query 는 읽기 문장만 받는다. 쓰기 도구는 '쓰기 허용' 을 켠 경우에만 만든다.
const footer = (name, title, writeTool) => `
const readable = (sql) => /^(select|with|show|describe|desc|explain)\\b/i.test(
  String(sql).replace(/^(\\s|\\(|--[^\\n]*\\n|\\/\\*[\\s\\S]*?\\*\\/)+/, ""));

if (process.argv.includes("--test")) {
  try {
    console.log("OK " + (await listTables()).length);
    process.exit(0);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const server = new Server({ name: ${JSON.stringify(name)}, version: "1.0.0" }, { capabilities: { tools: {} } });
const sqlInput = { type: "object", properties: { sql: { type: "string" } }, required: ["sql"] };
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    { name: "query", description: "Run a read-only SQL query on the ${title} database", inputSchema: sqlInput },
    { name: "list_tables", description: "List tables", inputSchema: { type: "object", properties: {} } },${writeTool ? `
    { name: ${JSON.stringify(writeTool)}, description: "Run a write SQL statement (INSERT, UPDATE, DELETE, DDL). Use with caution.", inputSchema: sqlInput },` : ''}
  ],
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    let rows;
    if (name === "list_tables") rows = await listTables();
    else if (name === "query") {
      if (!readable(args.sql)) throw new Error("query 는 읽기 문장만 실행합니다.");
      rows = await read(args.sql);
    }${writeTool ? ` else if (name === ${JSON.stringify(writeTool)}) rows = await write(args.sql);` : ''}
    else throw new Error("Unknown tool");
    return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
  } catch (error) {
    return { content: [{ type: "text", text: "Error: " + error.message }], isError: true };
  }
});
await server.connect(new StdioServerTransport());
`;

const templates = {
  mariadb: (o) => header('MariaDB') + `import mysql from "mysql2/promise";

const dbConfig = ${JSON.stringify({ host: o.host, port: o.port, user: o.user, password: o.password, database: o.database, connectTimeout: 10000 }, null, 2)};

async function use(work) {
  const connection = await mysql.createConnection(dbConfig);
  try { return await work(connection); } finally { await connection.end(); }
}
const listTables = () => use(async (c) => (await c.query("SHOW TABLES"))[0]);
// 읽기 전용 트랜잭션에서 한 문장만 실행하고 되돌린다
const read = (sql) => use(async (c) => {
  await c.query("START TRANSACTION READ ONLY");
  try { return (await c.execute(sql))[0]; } finally { await c.query("ROLLBACK"); }
});
const write = (sql) => use(async (c) => (await c.execute(sql))[0]);
` + footer(o.server, 'MariaDB', o.allowWrite && 'write_query'),

  postgresql: (o) => header('PostgreSQL') + `import pg from "pg";

const dbConfig = ${JSON.stringify({ host: o.host, port: o.port, user: o.user, password: o.password, database: o.database, connectionTimeoutMillis: 10000 }, null, 2)};
const schema = ${JSON.stringify(o.schema)};

async function use(work) {
  const client = new pg.Client(dbConfig);
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}
// queryMode extended: 한 번에 한 문장만 실행된다
const one = (c, text, values) => c.query({ text, values, queryMode: "extended" }).then((r) => r.rows);
const listTables = () => use((c) => one(c, "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name", [schema]));
const read = (sql) => use(async (c) => {
  await c.query("BEGIN READ ONLY");
  try {
    await c.query("SELECT set_config('search_path', $1, true)", [schema]);
    return await one(c, sql);
  } finally { await c.query("ROLLBACK"); }
});
const write = (sql) => use((c) => one(c, sql));
` + footer(o.server, 'PostgreSQL', o.allowWrite && 'write_query'),

  oracle: (o) => header('Oracle') + `import oracledb from "oracledb";

// Instant Client 가 있으면 Thick 모드(구버전 DB 접속), 없으면 Thin 모드
const libDir = ${JSON.stringify(o.libDir)};
if (libDir) oracledb.initOracleClient({ libDir });
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

const dbConfig = ${JSON.stringify({ user: o.user, password: o.password, connectString: `(DESCRIPTION=(CONNECT_TIMEOUT=10)(ADDRESS=(PROTOCOL=TCP)(HOST=${o.host})(PORT=${o.port}))(CONNECT_DATA=(${o.idKind}=${o.database})))` }, null, 2)};

async function use(work) {
  const connection = await oracledb.getConnection(dbConfig);
  try { return await work(connection); } finally { await connection.close(); }
}
const listTables = () => use(async (c) => (await c.execute("SELECT table_name FROM user_tables ORDER BY table_name")).rows);
const read = (sql) => use(async (c) => {
  await c.execute("SET TRANSACTION READ ONLY");
  try { return (await c.execute(sql)).rows; } finally { await c.rollback(); }
});
const write = (sql) => use(async (c) => {
  const result = await c.execute(sql, [], { autoCommit: true });
  return { rowsAffected: result.rowsAffected };
});
` + footer(o.server, 'Oracle', o.allowWrite && 'execute'),
};

module.exports = { TYPES, templates };
