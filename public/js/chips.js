// 모드·모델·생각 깊이 선택
let config = []; // 모델, 생각 깊이, 속도
let prices = {};
const option = (id) => config.find((c) => c.id === id);
const choices = (c) => (c?.options || []).flatMap((o) => o.options || [o]);

// "Sidekick: Free" 처럼 일부만 무료인 유료 모델이 있어 정확히 Free 인 것만 무료로 본다
const isFree = (price) => price === 'Free';

function renderModels() {
  const model = option('model');
  const word = $('modelfilter').value.toLowerCase();
  const list = choices(model).filter((o) => {
    if (word && !(o.name + o.value).toLowerCase().includes(word)) return false;
    return !$('freeonly').checked || o.value === model.currentValue || isFree(prices[o.value]);
  });
  $('models').replaceChildren(...list.map((o) => {
    const price = prices[o.value];
    const row = el('button', 'model' + (isFree(price) ? ' free' : '') + (o.value === model.currentValue ? ' on' : ''), o.name);
    row.type = 'button';
    row.append(el('span', '', price || '요금 정보 없음'));
    row.onclick = () => {
      $('picker').hidden = true;
      if (o.value !== model.currentValue) changeConfig('model', o.value);
    };
    return row;
  }));
  if (!list.length) $('models').append('해당하는 모델이 없습니다');
}

// 브라우저 기본 선택 목록은 꾸밀 수 없어 직접 만든다
function fancySelect(c) {
  const list = choices(c);
  const wrap = el('div', 'fsel');
  const head = el('button', 'fhead', list.find((o) => o.value === c.currentValue)?.name || c.currentValue);
  head.type = 'button';
  head.title = c.id === 'speed' ? '속도 (Ultrafast 는 유료일 수 있음)' : '생각 깊이';
  head.disabled = !ready || busy;
  head.setAttribute('aria-expanded', 'false');
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  menu.append(el('small', '', c.id === 'speed' ? '속도' : '생각 깊이'), ...list.map((o) => {
    const item = el('button', o.value === c.currentValue ? 'on' : '', o.name);
    item.type = 'button';
    item.onclick = () => {
      closeMenus();
      if (o.value !== c.currentValue) changeConfig(c.id, o.value);
    };
    return item;
  }));
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
  };
  wrap.append(head, menu);
  return wrap;
}
// 워크스페이스도 다른 선택창과 같은 모양으로. 값과 change 이벤트는 숨긴 select 가 그대로 맡는다
function renderWorkspace() {
  const select = $('workspace');
  const head = el('button', 'fhead');
  head.type = 'button';
  head.title = select.title;
  head.setAttribute('aria-expanded', 'false');
  head.append(icon('folder'), el('span', 'wsname', select.selectedOptions[0]?.textContent || '워크스페이스'));
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  menu.append(el('small', '', '워크스페이스'), ...[...select.options].map((o) => {
    const item = el('button', o.selected ? 'on' : '', o.textContent);
    item.type = 'button';
    item.onclick = () => {
      closeMenus();
      if (o.value === select.value) return;
      select.value = o.value;
      renderWorkspace();
      select.dispatchEvent(new Event('change'));
    };
    return item;
  }));
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
  };
  $('wsbox').replaceChildren(head, menu);
}
function closeMenus(except) {
  for (const wrap of document.querySelectorAll('.fsel')) {
    if (wrap === except) continue;
    wrap.querySelector('.fmenu').hidden = true;
    wrap.querySelector('.fhead').setAttribute('aria-expanded', 'false');
  }
}
document.addEventListener('click', (e) => closeMenus(e.target.closest('.fsel')));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

function configControls() {
  const model = option('model');
  if (!model) return [];
  const current = choices(model).find((o) => o.value === model.currentValue);
  const button = el('button', '', `${current?.name || model.currentValue} ▾`);
  button.id = 'modelbtn';
  button.type = 'button';
  button.disabled = !ready || busy;
  button.onclick = () => { $('picker').hidden = !$('picker').hidden; renderModels(); $('modelfilter').focus(); };
  const selects = ['thought_level', 'speed'].map(option).filter(Boolean).map(fancySelect);
  return [button, ...selects];
}

const modes = el('div');
modes.id = 'modes';
const glider = el('span');
glider.id = 'glider';
modes.append(glider);
function placeGlider() {
  const on = modes.querySelector('button.on');
  glider.style.opacity = on?.offsetWidth ? 1 : 0;
  if (!on?.offsetWidth) return;
  modes.dataset.mode = on.dataset.mode;
  Object.assign(glider.style, { width: on.offsetWidth + 'px', height: on.offsetHeight + 'px', translate: `${on.offsetLeft}px ${on.offsetTop}px` });
}
new ResizeObserver(placeGlider).observe(modes);

// 서버 응답을 기다리지 않고 화면부터 바꾼다. 실패하면 되돌린다
const pending = new Map(); // 바꾸는 중인 값. 그 사이에 온 이전 상태로 덮어쓰지 않는다
async function changeMode(value) {
  const before = $('mode').value;
  if (value === before) return;
  const at = sid;
  pending.set('mode', value);
  $('mode').value = value;
  renderChips();
  const ok = await post('mode', { modeId: value });
  if (pending.get('mode') !== value) return;
  pending.delete('mode');
  if (!ok && at === sid) { $('mode').value = before; renderChips(); }
}
async function changeConfig(id, value) {
  const before = option(id)?.currentValue;
  const at = sid;
  const show = (v) => { const c = option(id); if (c) { c.currentValue = v; renderChips(); } };
  pending.set(id, value);
  show(value);
  const ok = await post('config', { configId: id, value });
  if (pending.get(id) !== value) return;
  pending.delete(id);
  if (!ok && at === sid) show(before);
}

function renderChips() {
  const list = [...$('mode').options];
  const buttons = () => [...modes.querySelectorAll('button')];
  if (buttons().length !== list.length) {
    buttons().forEach((button) => button.remove());
    modes.append(...list.map(() => Object.assign(el('button'), { type: 'button' })));
  }
  buttons().forEach((chip, i) => {
    const o = list[i];
    chip.textContent = o.text;
    chip.dataset.mode = o.text.split(' ')[0].toLowerCase();
    chip.className = o.value === $('mode').value ? 'on' : '';
    chip.disabled = !ready;
    chip.onclick = () => changeMode(o.value);
  });
  modes.hidden = !list.length;
  if (modes.parentNode !== $('chips')) $('chips').prepend(modes);
  while (modes.nextSibling) modes.nextSibling.remove();
  $('chips').append(...configControls());
  placeGlider();
}
