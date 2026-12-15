// DB MCP 생성 창
const DB_PORTS = { mariadb: 3306, oracle: 1521, postgresql: 5432 };
function dbFields() {
  const form = $('dbform'), type = form.elements.type.value;
  for (const label of form.querySelectorAll('[data-for]')) label.hidden = label.dataset.for !== type;
  form.elements.port.placeholder = DB_PORTS[type];
  $('dbnamelabel').textContent = type === 'oracle' ? 'SID 또는 서비스명' : 'DB 이름';
}
function dbState(text, kind) { $('dbstate').textContent = text; $('dbstate').className = kind || ''; }
const DB_NOTE = '접속 정보는 이 PC의 index.js 에 그대로 저장됩니다.\n없는 도구는 자동으로 받습니다: Node.js, 구버전 Oracle 용 Instant Client(Oracle 라이선스 적용).';
let dbVersion = 0; // 입력이 바뀌면 올라간다. 확인한 값 그대로일 때만 생성할 수 있다
let dbBusy = false;
function dbChanged() {
  dbVersion++;
  if (!$('dbcreate').disabled) dbState('내용이 바뀌었습니다. 연결 확인을 다시 눌러 주세요.');
  $('dbcreate').disabled = true;
}
let dbEditing = ''; // 고치는 중인 MCP 이름. 비어 있으면 새로 만드는 중
function dbMode(name) {
  dbEditing = name;
  const form = $('dbform');
  $('dbmodal').querySelector('h3').textContent = name ? `DB MCP 수정 · ${name}` : 'DB MCP 생성';
  $('dbcreate').textContent = name ? '저장' : '생성';
  form.elements.type.disabled = form.elements.name.disabled = Boolean(name);
  form.elements.password.required = !name;
  form.elements.password.placeholder = name ? '비워 두면 그대로' : '';
  form.classList.toggle('editing', Boolean(name));
}
$('dbadd').onclick = () => { if (dbEditing) $('dbform').reset(); dbMode(''); dbFields(); $('dbcreate').disabled = true; dbState(DB_NOTE); $('dbmodal').showModal(); };
async function openDbEdit(name) {
  const info = await post('dbInfo', { name });
  if (!info) return;
  const form = $('dbform');
  form.reset();
  form.elements.type.value = info.type;
  form.elements.name.value = info.name.replace(/^[a-z]+-/, '');
  for (const key of ['host', 'port', 'user', 'database']) form.elements[key].value = info[key];
  dbMode(info.name);
  dbFields();
  $('dbcreate').disabled = true;
  dbState(`고칠 파일: ${info.file}\n바꾼 뒤 연결 확인을 하면 저장할 수 있습니다. 원본은 옆에 .devinui-backup 으로 남깁니다.`);
  $('dbmodal').showModal();
}
$('dbclose').onclick = () => $('dbmodal').close();
$('dbmodal').onclose = () => { $('dbform').elements.password.value = ''; dbChanged(); };
$('dbform').elements.type.onchange = dbFields;
$('dbform').oninput = dbChanged;
async function dbSend(action) {
  const form = $('dbform');
  const body = Object.fromEntries(new FormData(form));
  body.allowWrite = form.elements.allowWrite.checked;
  if (dbEditing) { body.name = dbEditing; action = action === 'testDbMcp' ? 'testDbEdit' : 'saveDbEdit'; }
  dbBusy = true;
  $('dbcheck').disabled = $('dbcreate').disabled = true;
  try {
    const res = await fetch('/api/' + action, { method: 'POST', headers: { 'content-type': 'application/json', 'x-devin-ui': '1' }, body: JSON.stringify({ sid, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    dbState(data.error || '요청에 실패했습니다.', 'bad');
    toast(action.startsWith('test') ? 'DB 연결에 실패했습니다.' : 'MCP 생성에 실패했습니다.', 'error');
  } catch {
    dbState('서버에 연결하지 못했습니다.', 'bad');
    toast('서버에 연결하지 못했습니다.', 'error');
  } finally {
    dbBusy = false;
    $('dbcheck').disabled = false;
  }
  return null;
}
$('dbform').onsubmit = async (event) => {
  event.preventDefault();
  if (dbBusy) return;
  const version = dbVersion;
  dbState('연결을 확인하는 중입니다. 처음이라 필요한 도구를 내려받으면 몇 분 걸릴 수 있습니다…');
  const data = await dbSend('testDbMcp');
  if (!data || version !== dbVersion) return;
  $('dbcreate').disabled = false;
  const found = `연결됐습니다. 테이블 ${data.tables}개 확인.${data.installed.length ? ' 새로 설치: ' + data.installed.join(', ') : ''}`;
  dbState(found + (dbEditing ? '\n저장 버튼을 누르면 접속 정보가 바뀝니다.' : '\n생성 버튼을 누르면 MCP 가 만들어집니다.'), 'good');
  toast(found, data.tables ? 'success' : 'warning');
};
$('dbcreate').onclick = async () => {
  if (dbBusy) return;
  const version = dbVersion;
  dbState(dbEditing ? '저장하는 중입니다…' : '만드는 중입니다…');
  const data = await dbSend('createDbMcp');
  if (!data) { if (version === dbVersion) $('dbcreate').disabled = false; return; }
  $('dbmodal').close();
  $('dbform').reset();
  if (dbEditing) return toast(data.changed ? `${data.name} 접속 정보를 저장했습니다. 다시 연결합니다.` : '바뀐 내용이 없습니다.');
  toast(`${data.name} 생성 완료. 테이블 ${data.tables}개 확인.\n${data.folder}`);
};
