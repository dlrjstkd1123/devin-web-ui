// 라이트·다크 모드
function applyTheme() {
  const light = localStorage.getItem('theme') === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('theme').replaceChildren(icon(light ? 'moon' : 'sun'), light ? '다크' : '라이트');
}
$('theme').onclick = () => {
  localStorage.setItem('theme', document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  applyTheme();
};
window.addEventListener('storage', (e) => { if (e.key === 'theme') applyTheme(); }); // 나눠 띄운 화면도 함께
applyTheme();

// 가운데 영역(대화, 입력창, 파일 보기)의 글씨 크기. 사이드바는 그대로 둔다
const FONT_SIZES = [['70', '아주 작게'], ['80', '작게'], ['90', '조금 작게'], ['100', '보통'], ['115', '조금 크게'], ['130', '크게'], ['150', '아주 크게']];
function applyFontSize() {
  const size = FONT_SIZES.some(([v]) => v === localStorage.getItem('fontsize')) ? localStorage.getItem('fontsize') : '100';
  document.documentElement.style.setProperty('--zoom', Number(size) / 100);
  const head = el('button', 'fhead', `글씨 ${size}%`);
  head.type = 'button';
  head.title = '가운데 영역의 글씨 크기';
  head.setAttribute('aria-expanded', 'false');
  const menu = el('div', 'fmenu');
  menu.hidden = true;
  menu.append(el('small', '', '글씨 크기'), ...FONT_SIZES.map(([value, name]) => {
    const item = el('button', value === size ? 'on' : '', `${name} ${value}%`);
    item.type = 'button';
    item.onclick = () => { localStorage.setItem('fontsize', value); applyFontSize(); };
    return item;
  }));
  head.onclick = () => {
    const show = menu.hidden;
    closeMenus();
    menu.hidden = !show;
    head.setAttribute('aria-expanded', String(show));
  };
  $('fontbox').replaceChildren(head, menu);
}
applyFontSize();
window.addEventListener('storage', (e) => { if (e.key === 'fontsize') applyFontSize(); });
