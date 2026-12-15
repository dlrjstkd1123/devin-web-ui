// / 를 치면 뜨는 스킬 목록
// "/" 로 시작하면 스킬 목록을 띄운다. ↑↓ 로 고르고 Enter·Tab 으로 넣는다
let slashItems = [], slashAt = 0;
function closeSlash() { slashItems = []; $('slash').hidden = true; }
function chooseSkill(key) {
  $('input').value = `/${skills.get(key).commands[0]} `;
  closeSlash();
  $('input').focus();
}
function markSlash() {
  [...$('slash').children].forEach((row, i) => row.classList.toggle('on', i === slashAt));
  $('slash').children[slashAt]?.scrollIntoView({ block: 'nearest' });
}
function renderSlash() {
  const typed = $('input').value.match(/^\/(\S*)$/);
  if (!typed) return closeSlash();
  const word = typed[1].toLowerCase();
  const rank = (key) => (skillName(key).toLowerCase().startsWith(word) ? 0 : 1);
  slashItems = [...skills.keys()]
    .filter((key) => skills.get(key).commands[0].toLowerCase().includes(word))
    .sort((a, b) => rank(a) - rank(b) || isTeam(b) - isTeam(a) || skillName(a).localeCompare(skillName(b)));
  slashAt = 0;
  const rows = slashItems.map((key) => {
    const row = el('button');
    row.type = 'button';
    row.append(el('b', '', '/' + skillName(key)), el('em', '', isTeam(key) ? '공통' : '개인'), el('span', '', skills.get(key).description));
    row.onmousedown = (event) => { event.preventDefault(); chooseSkill(key); };
    return row;
  });
  if (!rows.length) rows.push(el('p', '', skills.size ? '맞는 스킬이 없습니다' : '새 대화를 열면 스킬 목록이 나옵니다'));
  $('slash').replaceChildren(...rows);
  $('slash').hidden = false;
  markSlash();
}
$('input').oninput = renderSlash;
$('input').onblur = closeSlash;
$('input').onkeydown = (event) => {
  if (!$('slash').hidden && !event.isComposing) {
    if (event.key === 'Escape') { event.preventDefault(); return closeSlash(); }
    if (slashItems.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      slashAt = (slashAt + (event.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length;
      return markSlash();
    }
    if (slashItems.length && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
      event.preventDefault();
      return chooseSkill(slashItems[slashAt]);
    }
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('form').requestSubmit();
  }
};
