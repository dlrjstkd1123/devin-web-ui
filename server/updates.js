// Devin 이 보내는 대화 갱신 처리
const { META } = require('./config');
const { clients } = require('./state');
const { send, emit, broadcastSessions } = require('./events');
const { trackChange } = require('./changes');

function onUpdate(s, update) {
  const kind = update.sessionUpdate;
  if (!s.loading && (kind === 'tool_call' || kind === 'tool_call_update')) trackChange(s, update);
  if (kind === 'current_mode_update') s.modeId = update.currentModeId;
  if (kind === 'config_option_update') s.config = update.configOptions;
  if (kind === 'session_info_update' && update.title) {
    s.title = update.title;
    broadcastSessions();
  }
  // 목록·설정·사용량은 마지막 값만 있으면 되므로 기록에 쌓지 않는다.
  if (META.includes(kind)) {
    s.meta.set(kind, { type: 'update', update });
    for (const res of clients) if (res.sid === s.sid) send(res, { type: 'update', update });
    return;
  }
  if (s.loading) {
    // 다시 연결할 때 흘러나오는 지난 내용은 이미 갖고 있으므로 버린다.
    if (s.loading === 'discard') return;
    if (kind === 'user_message_chunk') {
      const last = s.history.at(-1);
      if (last?.type === 'user') last.text += update.content.text || '';
      else s.history.push({ type: 'user', text: update.content.text || '' });
      return;
    }
    return void s.history.push({ type: 'update', update });
  }
  emit(s, { type: 'update', update });
}

module.exports = { onUpdate };
