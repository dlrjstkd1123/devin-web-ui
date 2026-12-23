// 서브에이전트가 실제로 쓴 모델. ACP 는 'Subagent Default' 같은 별칭만 보내므로 Devin 의 기록 파일에서 읽는다.
// Devin 내부 형식이라 언제든 바뀔 수 있다. 읽지 못하면 빈 값을 돌려주고 화면은 별칭만 보여준다.
const path = require('path');
const os = require('os');
const { readPrices } = require('./account');

const dataDir = process.platform === 'win32'
  ? process.env.APPDATA && path.join(process.env.APPDATA, 'Devin')
  : path.join(os.homedir(), '.local', 'share', 'devin');

// 서브에이전트의 마지막 말부터 거슬러 올라가며 처음 만나는 모델이 지금 쓰는 모델이다
function readModels(sid) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'cli', 'sessions.db'), { readOnly: true });
  try {
    const node = db.prepare('select parent_node_id as parent, chat_message as message, metadata from message_nodes where session_id = ? and node_id = ?');
    const found = {};
    for (const head of db.prepare('select agent_id, chain_node_id from subagent_heads where session_id = ?').all(sid)) {
      for (let id = head.chain_node_id, steps = 0; id != null && steps < 300; steps += 1) {
        const row = node.get(sid, id);
        if (!row) break;
        const model = `${row.message}${row.metadata || ''}`.match(/"generation_model":"([\w.-]+)"/)?.[1];
        if (model) {
          found[head.agent_id] = model;
          break;
        }
        id = row.parent;
      }
    }
    return found;
  } finally {
    db.close();
  }
}

async function agentModels(sid) {
  try {
    const found = readModels(String(sid || ''));
    const prices = await readPrices();
    return Object.fromEntries(Object.entries(found).map(([agent, model]) => [agent, { model, price: prices[model] || '' }]));
  } catch {
    return {};
  }
}

module.exports = { agentModels };
