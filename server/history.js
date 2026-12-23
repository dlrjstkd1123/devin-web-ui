// 긴 지난 대화를 줄인다

// 지난 대화는 수백 MB 가 되기도 해서, 최근 요청만 남기고 긴 내용은 자른다.
const KEEP_TURNS = 20;
const clip = (value) => {
  if (value?.type === 'diff') {
    const big = (value.oldText?.length || 0) + (value.newText?.length || 0) > 1000000;
    return big ? { type: 'diff', path: value.path, tooBig: true } : value;
  }
  if (typeof value === 'string') return value.length > 2000 ? value.slice(0, 2000) + '\n… (생략)' : value;
  if (Array.isArray(value)) return value.slice(0, 50).map(clip);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clip(v)]));
  return value;
};

function compact(history) {
  const starts = history.flatMap((e, i) => (e.type === 'user' ? [i] : []));
  const from = starts.length > KEEP_TURNS ? starts[starts.length - KEEP_TURNS] : 0;
  const result = from ? [{ type: 'error', text: `이전 요청 ${starts.length - KEEP_TURNS}개는 생략했습니다. 최근 ${KEEP_TURNS}개만 표시합니다.` }] : [];
  const tools = new Map();
  let answer = null; // 이어지는 답변 조각은 하나로 합친다
  for (const e of history.slice(from)) {
    const u = e.update;
    const kind = u?.sessionUpdate;
    if (kind === 'agent_thought_chunk' || kind === 'session_info_update') continue;
    if (kind === 'agent_message_chunk') {
      if (answer) answer.update.content.text += u.content.text || '';
      else result.push((answer = { type: 'update', update: { sessionUpdate: kind, content: { type: 'text', text: u.content.text || '' } } }));
      continue;
    }
    answer = null;
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      let tool = tools.get(u.toolCallId);
      if (!tool) {
        tool = { type: 'update', update: { sessionUpdate: 'tool_call', toolCallId: u.toolCallId } };
        tools.set(u.toolCallId, tool);
        result.push(tool);
      }
      for (const [key, value] of Object.entries(u)) {
        if (key === 'sessionUpdate' || key === 'rawOutput' || value == null) continue;
        tool.update[key] = key === '_meta' ? { ...tool.update._meta, ...clip(value) } : clip(value);
      }
      continue;
    }
    result.push(e);
  }
  return result;
}

module.exports = { compact };
