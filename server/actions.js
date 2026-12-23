// 화면에서 오는 요청 (/api/<이름>)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDbMcp } = require('./db-mcp');
const { readDbMcp, editDbMcp } = require('./db-mcp/edit');
const { state, sessions } = require('./state');
const { emit, emitGlobal, broadcastSessions } = require('./events');
const { isDirectory, toWorkspace, allWorkspaces, saveWorkspace, pickPath, writeWorkspace, workspaceOf } = require('./workspaces');
const { userMcpFile, mcpFiles, setMcpDisabled, showConfiguredMcp, showSkills } = require('./mcp');
const { execFile } = require('child_process');
const { DEVIN, DEVIN_HELP, teamPrefix } = require('./config');
const { sendChanges, revert } = require('./changes');
const { onUpdate } = require('./updates');
const { answerPermission } = require('./hub');
const { createSession, newSession, ensureLive, scheduleReload, isReloadPending, find } = require('./sessions');
const { layerList, buildRevision } = require('./revise');

// 퍼블리싱했던 대화에 이어서 보낸다. 서버를 다시 켠 뒤면 대화부터 다시 열고, 고른 모델로 바꾼 다음 보낸다
async function sendToTalk({ ws, sid, model }, message) {
  if (!sid) throw new Error('이어서 요청할 퍼블리싱 대화가 없습니다.');
  if (!sessions.has(sid)) await actions.open({ sid, cwd: ws, workspace: ws });
  if (model) await actions.config({ sid, configId: 'model', value: String(model) });
  await actions.prompt({ sid, ...message });
}
const attach = require('./attach');
const { killTerminal, openTerminal, closeTerminal, writeTerminal, resizeTerminal } = require('./terminal');
const { isMcpFile, editable, writeText } = require('./files');
const { rewrite, cancelRewrite } = require('./rewrite');
const { agentModels } = require('./agent-models');
const { setSubagents } = require('./subagents');
const { setReviewLimit } = require('./review-limit');
const erd = require('./erd');
const pub = require('./publish');
const hwpx = require('./hwpx');
const ut = require('./unittest');

const actions = {
  // 팀 플러그인(공통 스킬)을 지금 받아 온다. 받은 뒤 스킬 목록을 다시 읽고, 대화가 한가할 때 Devin 을 다시 켠다.
  // 서버가 켜질 때 도는 자동 업데이트와 겹치면 'please retry' 오류가 나므로 잠시 뒤 다시 한다.
  // 끝나면 왜 안 받아졌는지(로그인 안 됨 / 팀 계정 아님 / git 없음)를 가려서 알려 준다
  async pluginsUpdate() {
    let last = { ok: false, text: '' };
    for (let tries = 0; tries < 4; tries++) {
      last = await new Promise((resolve) => execFile(DEVIN, ['plugins', 'update'], { timeout: 90000, maxBuffer: 2e6 }, (error, stdout = '', stderr = '') => {
        const text = error?.code === 'ENOENT' ? DEVIN_HELP : `${stdout}\n${stderr}`.trim().slice(-600);
        resolve({ ok: !error, text: error && !text ? error.message : text, missing: error?.code === 'ENOENT' });
      }));
      if (last.ok || !/please retry/i.test(last.text)) break;
      await new Promise((done) => setTimeout(done, 2500));
    }
    const run = (args) => new Promise((resolve) => execFile(DEVIN, args, { timeout: 30000, maxBuffer: 1e6 }, (error, stdout = '') => resolve(error ? '' : stdout.trim())));
    const listed = last.missing ? '' : (await run(['plugins', 'list'])).slice(0, 500);
    const status = last.missing ? '' : await run(['auth', 'status']);
    // 받기에 실패한 이유는 Devin 이 plugins/lock.json 의 resolve_failures 에 남긴다
    let failures = '';
    try { failures = JSON.stringify(JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'devin', 'cli', 'plugins', 'lock.json'), 'utf8')).resolve_failures || ''); } catch {}
    const prefix = teamPrefix();
    const team = Boolean(prefix) && new RegExp(prefix, 'i').test(listed);
    let diagnosis = { kind: 'ok', message: '' };
    if (last.missing) diagnosis = { kind: 'devin', message: DEVIN_HELP };
    else if (!/logged in/i.test(status)) diagnosis = { kind: 'login', message: 'Devin CLI 에 로그인돼 있지 않습니다. IDE 로그인과는 별개라서 따로 로그인해야 합니다. 아래 "Devin 로그인" 버튼을 누르세요.' };
    else if (/git/i.test(failures) && !team) diagnosis = { kind: 'git', message: '팀 플러그인을 받으려면 git 이 필요한데 찾지 못했습니다. Git for Windows 를 설치한 뒤 앱을 다시 켜 주세요.' };
    else if (!team) diagnosis = { kind: 'account', message: `로그인한 계정에 팀 플러그인(${prefix || '팀 prefix 가 team.json 에 없음'})이 없습니다. 팀에 속한 계정으로 로그인했는지 확인하세요. 브라우저에 남은 다른 계정으로 자동 로그인될 수 있습니다.` };
    if (last.ok && team) { showSkills(state.cwd); scheduleReload(); }
    return { ...last, ok: last.ok && diagnosis.kind === 'ok', plugins: listed, diagnosis };
  },
  // CLI 로그인 (브라우저가 열린다). 끝나면 화면에서 다시 받아오기를 누르면 된다
  devinLogin() {
    const child = require('child_process').spawn(DEVIN, ['auth', 'login'], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return { started: true };
  },
  pubStatus: ({ ws }) => pub.status(ws),
  pubConfig: ({ ws, ...input }) => pub.saveConfig(ws, input),
  pubFigma: ({ ws }) => pub.figmaCapture(ws),
  pubDevCheck: ({ ws }) => pub.devCheck(ws),
  pubShot: ({ ws, route, width, height }) => pub.resultCapture(ws, { route, width, height }),
  // 퍼블리싱 요청은 보통 대화와 같다. 그래서 새 대화를 열어 보내고, 권한 요청과 변경 내용도 대화 화면에서 그대로 볼 수 있다
  pubPing: ({ name }) => pub.ping(String(name || '')),
  pubReconnect: () => { scheduleReload(); }, // Devin 을 다시 켜면 MCP 도 새로 접속한다
  // 화면 그림을 읽을 수 있는 모델만 보여 준다
  pubModels() {
    const models = require('./rewrite');
    return models.listModels().then((list) => ({ list: list.filter((m) => m.images), current: models.defaultModel() }));
  },
  pubContinue: (body) => sendToTalk(body, { text: '끊긴 곳부터 이어서 퍼블리싱을 마무리해 줘. 앞에서 실패한 Figma MCP 호출은 다시 시도하면 돼.' }),
  async pubRun({ ws, version, node, description, route, model }) {
    const skills = await pub.skillList(ws);
    if (!skills.some((s) => s.name === pub.PUBLISH_SKILL)) throw new Error(`${pub.PUBLISH_SKILL} 스킬이 없습니다. 팀 플러그인을 업데이트해 주세요.`);
    const { sid } = await actions.newSession({ cwd: ws });
    if (model) await actions.config({ sid, configId: 'model', value: String(model) });
    await actions.prompt({ sid, text: pub.buildPrompt({ version, node, description, route, skills }) });
    pub.saveLast(ws, { sid, route, node: node?.id || '' });
    return { sid };
  },
  pubLast: ({ ws }) => pub.readLast(ws),
  // 표시한 곳 수정 요청: 퍼블리싱했던 그 대화에 이어서 보낸다
  async pubRevise({ ws, sid, route, node, marks, note, model }) {
    const list = (Array.isArray(marks) ? marks : []).slice(0, 12).filter((m) => m?.text && m.right);
    const said = String(note?.text || '').trim().slice(0, 4000);
    if (!list.length && !said) throw new Error('보낼 요청이 없습니다.');
    if (!sid) throw new Error('이어서 요청할 퍼블리싱 대화가 없습니다.');
    if (!pub.elements(ws)) await pub.resultCapture(ws, { route, node }).catch(() => {}); // 요소 정보 없이 찍은 예전 결과
    const layers = node && list.some((m) => m.left) ? await pub.layerXml(node).then(layerList).catch(() => null) : null;
    await sendToTalk({ ws, sid, model }, buildRevision({ route, marks: list, note: said ? { ...note, text: said } : null, dom: pub.elements(ws), layers }));
    pub.saveLast(ws, { sid, route, node: node || '' });
    return { sid };
  },
  erdDraft: (body) => erd.draft(body),
  hwpxDraft: (body) => hwpx.draft(body),
  hwpxMake: (body) => hwpx.make(body),
  hwpxReveal: (body) => hwpx.reveal(body),
  hwpxOpen: (body) => hwpx.open(body),
  async utStart({ ws, target, note, url, model }) {
    if (!String(target || '').trim()) throw new Error('테스트할 메뉴나 화면을 적어 주세요.');
    const skills = await pub.skillList(ws);
    const skill = skills.find((s) => s.name === ut.SKILL);
    if (!skill) throw new Error(`${ut.SKILL} 스킬이 없습니다. 팀 플러그인을 업데이트해 주세요.`);
    const run = ut.newRun();
    const { sid } = await actions.newSession({ cwd: ws });
    if (model) await actions.config({ sid, configId: 'model', value: String(model) });
    await actions.config({ sid, configId: 'mode', value: 'bypass' }); // 승인창에서 멈추지 않게 (프롬프트가 코드 읽기와 항목 파일 저장으로 범위를 제한한다)
    await actions.prompt({ sid, text: ut.buildPrompt({ full: skill.full, target, note, url, run }) });
    return { sid, run };
  },
  utItems({ sid, run }) {
    const s = find(sid);
    const calls = (s?.history || []).filter((h) => h.type === 'update' && h.update?.sessionUpdate === 'tool_call');
    return { busy: Boolean(s?.busy), waiting: (s?.permissions.size || 0) > 0, calls: calls.length, last: String(calls.at(-1)?.update?.title || '').slice(0, 80), items: ut.readItems(run) };
  },
  utExport: (body) => ut.exportItems(body),
  utReveal: (body) => ut.reveal(body),
  utOpen: (body) => ut.open(body),
  erdModels: () => require('./rewrite').listModels().then((list) => ({ list })),
  erdResolve: ({ ws, names }) => erd.resolveNames(ws, names),
  erdGenerate: (body) => erd.generate(body),
  erdTerms: (body) => erd.addTerms(body),
  erdRemove: ({ ws, kind }) => erd.removeFile(ws, kind),
  erdOpen: ({ file }) => erd.openErwin(file),
  erdFolder: ({ dir }) => erd.openFolder(dir),
  rewrite: ({ text, mode, rid }) => rewrite(text, mode, rid),
  rewriteCancel: ({ rid }) => cancelRewrite(rid),
  agentModels: ({ sid }) => agentModels(sid),
  reviewLimit: ({ limit }) => setReviewLimit(limit),
  // 이미 열린 대화는 Devin 을 다시 켜야 적용된다 (작업 중이면 끝난 뒤에 켠다)
  subagents: ({ on }) => {
    const result = setSubagents(on);
    scheduleReload();
    return { ...result, later: [...sessions.values()].some((s) => s.busy) };
  },

  async addWorkspace({ cwd, pick }) {
    const target = pick ? await pickPath(pick) : cwd;
    if (pick && !target) return { cancelled: true };
    const w = workspaceOf(target);
    saveWorkspace(w.id);
    return { cwd: w.id };
  },

  async pickFolder() {
    return { path: await pickPath('folder') };
  },

  async createWorkspace({ folders }) {
    const dirs = [...new Set((folders || []).map((f) => path.resolve(String(f))))].filter(isDirectory);
    if (!dirs.length) throw new Error('폴더를 하나 이상 넣어 주세요.');
    // 저장 창은 가장 최근에 쓴 워크스페이스 파일이 있는 곳에서 연다
    const recent = allWorkspaces().find((w) => w.id.endsWith('.code-workspace'));
    const file = await pickPath('save', { dir: recent ? path.dirname(recent.id) : os.homedir(), name: path.basename(dirs[0]) });
    if (!file) return { cancelled: true };
    const w = writeWorkspace(file, dirs);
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

  async prompt({ sid, text, images }) {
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
    h.request('session/prompt', { sessionId: s.sid, prompt: [{ type: 'text', text: note + text }, ...(images || []).map((data) => ({ type: 'image', mimeType: 'image/jpeg', data }))] })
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

  async termOpen({ sid, cwd, cols, rows, restart, agent, resume, folder }) {
    const folders = workspaceOf(cwd).folders;
    return openTerminal({ sid, cwd: folders.find((f) => f === folder) || folders[0], cols, rows, restart: Boolean(restart), agent, resume });
  },
  // 끌어다 놓은 파일의 진짜 경로 (이름·크기·수정 시각이 같은 파일을 이 컴퓨터에서 찾는다)
  async attachLocate({ ws, name, size, mtime }) { return attach.locate(ws, name, size, mtime); },
  // 탐색기에서 복사해 둔 파일의 경로
  async clipboardFiles() { return { paths: await attach.clipboardFiles() }; },

  async termKill({ cwd, agent, resume, createdAt }) {
    return killTerminal({ cwds: workspaceOf(cwd).folders, agent, resume, createdAt });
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
