// 요금제 표시와 화면 시작
// 일간·주간 요금 사용량 (1분마다, 그리고 작업이 끝날 때 다시 읽는다)
async function loadPlan() {
  const plan = await fetch('/usage').then((r) => r.json()).catch(() => ({}));
  const when = (label, q) => (q ? `${label} 초기화: ${new Date(q.resetAt).toLocaleString('ko-KR')}` : '');
  // 일간·주간을 막대로. 80% 를 넘으면 주황색
  const meter = (label, q) => {
    const box = el('span', 'meter' + (q && q.used >= 80 ? ' high' : ''));
    const bar = el('i');
    bar.append(el('u'));
    bar.firstChild.style.width = q ? `${Math.min(100, Math.max(q.used, 0))}%` : '0';
    box.append(el('small', '', label), bar, el('b', '', q ? `${q.used}%` : '–'));
    return box;
  };
  $('plan').replaceChildren(meter('일간', plan.daily), meter('주간', plan.weekly));
  $('plan').title = plan.daily || plan.weekly ? [when('일간', plan.daily), when('주간', plan.weekly)].filter(Boolean).join('\n') : '사용량을 가져오지 못했습니다. Devin 로그인 상태를 확인해 주세요.';
}
loadPlan();
setInterval(loadPlan, 60000);

// 마지막에 보던 워크스페이스로 돌아간다. 분할 화면은 주소에 적힌 것을 연다.
const lastSid = PANE ? params.get('sid') : localStorage.getItem('sid');
view('');
loading('boot', '불러오는 중…');
loadOverview(PANE ? params.get('ws') : localStorage.getItem('workspace')).then(async () => {
  const last = listed.find((t) => t.sid === lastSid);
  if (last) await openSession(last);
  else if (PANE && lastSid) view(lastSid);
  if (params.get('file')) await openFile(params.get('file'));
  if (params.get('term')) termStart(false, { agent: params.get('term'), resume: params.get('resume') || undefined, title: params.get('title') || undefined });
}).finally(() => loading('boot'));

// 어느 버전인지 구분되게 창 제목에 붙인다 (public/version.js)
if (window.APP_VERSION) document.title = `Devin UI v${window.APP_VERSION}`;
