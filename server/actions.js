// 화면에서 오는 요청 (/api/<이름>)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDbMcp } = require('./db-mcp');
const { readDbMcp, editDbMcp } = require('./db-mcp/edit');
const { state, sessions } = require('./state');
const { emit, emitGlobal, broadcastSessions } = require('./events');
const { toWorkspace, saveWorkspace, pickPath, workspaceOf } = require('./workspaces');
const { userMcpFile, mcpFiles, setMcpDisabled, showConfiguredMcp } = require('./mcp');
const { sendChanges, revert } = require('./changes');
const { onUpdate } = require('./updates');
const { answerPermission } = require('./hub');
const { createSession, newSession, ensureLive, scheduleReload, isReloadPending, find } = require('./sessions');
const { openTerminal, closeTerminal, writeTerminal, resizeTerminal } = require('./terminal');
const { isMcpFile, editable, writeText } = require('./files');
const { rewrite, cancelRewrite } = require('./rewrite');

const actions = {
  rewrite: ({ text, mode, rid }) => rewrite(text, mode, rid),
  rewriteCancel: ({ rid }) => cancelRewrite(rid),

  async addWorkspace({ cwd, pick }) {
    const target = pick ? await pickPath(pick) : cwd;
    if (pick && !target) return { cancelled: true };
    const w = workspaceOf(target);
    saveWorkspace(w.id);
    return { cwd: w.id };
  },

  async newSession({ cwd }) {
    const [first, ...extra] = workspaceOf(cwd).folders;
    const s = await newSession(first, extra);
    broadcastSessions();
    return { sid: s.sid };
  },

  async open({ sid, cwd, title, updatedAt, workspace }) {
    const created = !sessions.has(sid);
    const s = sessions.get(sid) || createSession(String(sid), workspaceOf(cwd).folders[0], title || '지난 대화');
    s.turns ||= 1;
    if (created) {
      s.updatedAt = updatedAt || s.updatedAt;
      s.extra = (workspace && toWorkspace(workspace)?.folders.filter((f) => f.toLowerCase() !== s.cwd.toLowerCase())) || [];
    }
    try {
      await ensureLive(s);
    } catch (error) {
      if (created) sessions.delete(s.sid);
      throw new Error('대화를 열지 못했습니다. 다른 창에서 열려 있을 수 있습니다. ' + error.message);
    }
    return { sid: s.sid };
  },

  async prompt({ sid, text }) {
    const s = find(sid);
    if (s.busy) throw new Error('이전 요청을 처리 중입니다.');
    if (isReloadPending() && !state.hub) throw new Error('다시 연결하는 중입니다. 잠시 후 보내 주세요.');
    await ensureLive(s);
    const h = state.hub;
    s.busy = true;
    s.turns += 1;
    s.updatedAt = new Date().toISOString();
    if (s.title === '새 대화') s.title = text.slice(0, 40);
    emit(s, { type: 'user', text });
    broadcastSessions();
    const finish = (events) => {
      if (state.hub !== h) return;
      s.busy = false;
      for (const event of events) emit(s, event);
      broadcastSessions();
      if (isReloadPending()) scheduleReload();
    };
    // 거부해서 되돌린 파일은 Devin 이 모르므로 다음 요청에 함께 알려 준다.
    const note = s.rejected.length ? `[안내] 사용자가 다음 파일의 변경을 거부해 원래대로 되돌렸습니다. 필요하면 다시 읽으세요: ${s.rejected.join(', ')}\n\n` : '';
    s.rejected = [];
    h.request('session/prompt', { sessionId: s.sid, prompt: [{ type: 'text', text: note + text }] })
      .then((r) => finish([{ type: 'turn_end', stopReason: r.stopReason }]))
      .catch((e) => finish([{ type: 'error', text: e.message }, { type: 'turn_end' }]));
  },

  async review({ sid, file, accept }) {
    const s = find(sid);
    if (s.busy) throw new Error('작업이 끝난 뒤에 눌러 주세요.');
    // 이 대화에서 Devin 이 바꾼 파일만 다룬다.
    const targets = file ? [file].filter((f) => s.changes.has(f)) : [...s.changes.keys()];
    const done = [], failed = [];
    for (const target of targets) {
      try {
        if (!accept) revert(target, s.changes.get(target));
        s.changes.delete(target);
        done.push(target);
      } catch (error) {
        failed.push(`${path.basename(target)}: ${error.message}`);
      }
    }
    if (!accept) s.rejected.push(...done);
    if (done.length) emit(s, { type: 'reviewed', files: done, accept: Boolean(accept) });
    sendChanges(s);
    if (failed.length) throw new Error(failed.join('\n'));
  },

  async saveFile({ ws, path: target, text, version, force }) {
    if (typeof text !== 'string') throw new Error('저장할 내용이 없습니다.');
    const file = editable(ws, target);
    const mcp = isMcpFile(file);
    if (mcp) {
      // 형식이 깨지면 MCP 가 전부 안 뜨므로 저장하지 않는다. 처음 고칠 때는 원본을 남긴다.
      try { JSON.parse(text.replace(/^\uFEFF/, '')); } catch (error) { throw new Error('JSON 형식이 올바르지 않습니다. ' + error.message); }
      const backup = file + '.devinui-backup';
      if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
    }
    const saved = writeText(file, text, version, Boolean(force));
    if (mcp && !saved.conflict) {
      showConfiguredMcp(workspaceOf(ws).folders[0]); // 지우거나 더한 것을 바로 목록에 반영한다
      scheduleReload();
    }
    return saved;
  },

  async termOpen({ sid, cwd, cols, rows, restart }) {
    return openTerminal({ sid, cwd: workspaceOf(cwd).folders[0], cols, rows, restart: Boolean(restart) });
  },
  async termClose({ sid, id }) { return closeTerminal(id, sid); },
  async termInput({ id, data }) { writeTerminal(id, data); },
  async termResize({ id, cols, rows }) { resizeTerminal(id, cols, rows); },

  async mcpFile() {
    const file = userMcpFile();
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
    }
    return { path: file };
  },

  async mode({ sid, modeId }) {
    const s = await ensureLive(find(sid));
    await state.hub.request('session/set_mode', { sessionId: s.sid, modeId });
    onUpdate(s, { sessionUpdate: 'current_mode_update', currentModeId: modeId });
  },

  async config({ sid, configId, value }) {
    const s = await ensureLive(find(sid));
    if (s.busy) throw new Error('작업 중에는 바꿀 수 없습니다.');
    const result = await state.hub.request('session/set_config_option', { sessionId: s.sid, configId, value });
    if (result?.configOptions) onUpdate(s, { sessionUpdate: 'config_option_update', configOptions: result.configOptions });
  },

  async testDbMcp({ sid, cwd, ...input }) {
    const [configFile, windsurf] = mcpFiles(os.homedir());
    return createDbMcp(input, { configFile, otherConfigs: [windsurf], testOnly: true });
  },
  async createDbMcp({ sid, cwd, ...input }) {
    const [configFile, windsurf] = mcpFiles(os.homedir());
    const made = await createDbMcp(input, { configFile, otherConfigs: [windsurf] });
    emitGlobal({ type: 'mcp_config', name: made.name, disabled: false });
    scheduleReload();
    return made;
  },
  // 이미 있는 DB MCP 고치기. 화면에는 비밀번호를 보내지 않는다
  async dbInfo({ name }) { return readDbMcp(mcpFiles(os.homedir()).slice(0, 2), String(name)).info; },
  async testDbEdit({ sid, cwd, ...input }) { return editDbMcp(input, { configFiles: mcpFiles(os.homedir()).slice(0, 2) }); },
  async saveDbEdit({ sid, cwd, ...input }) {
    const saved = await editDbMcp(input, { configFiles: mcpFiles(os.homedir()).slice(0, 2), save: true });
    if (saved.changed) scheduleReload();
    return saved;
  },
  async mcpToggle({ sid, cwd, name, disabled }) {
    const dir = sessions.get(sid)?.cwd || workspaceOf(cwd).folders[0];
    setMcpDisabled(mcpFiles(dir), String(name), Boolean(disabled));
    emitGlobal({ type: 'mcp_config', name: String(name), disabled: Boolean(disabled) });
    scheduleReload();
  },
  async cancel({ sid }) {
    const s = find(sid);
    if (!s.live || !state.hub) return;
    for (const requestId of [...s.permissions.keys()]) answerPermission(s, requestId, null);
    state.hub.write({ method: 'session/cancel', params: { sessionId: s.sid } });
  },

  async permission({ sid, requestId, optionId }) {
    answerPermission(find(sid), requestId, optionId);
  },
};

module.exports = { actions };
