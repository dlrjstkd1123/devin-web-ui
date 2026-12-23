// 상단 '자동화' 선택창: 자동화마다 registerTool 로 등록하면 목록에 나타난다
const TOOLS = [];

function registerTool(tool) {
  TOOLS.push(tool);
  renderTools();
}

function renderTools() {
  const head = el('button', 'fhead', '자동화');
  head.type = 'button';
  head.title = '반복 작업을 자동으로 만들어 주는 기능을 골라 씁니다';
  head.setAttribute('aria-expanded', 'false');
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  menu.append(el('small', '', '자동화 선택'), ...TOOLS.map((tool) => {
    const item = el('button', '', tool.name);
    item.type = 'button';
    if (tool.hint) item.append(el('span', 'hint', tool.hint));
    item.onclick = () => { closeMenus(); tool.open(); };
    return item;
  }));
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
  };
  $('toolbox').replaceChildren(head, menu);
}
renderTools();
