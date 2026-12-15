// 누를 때 퍼지는 물결
// 누른 자리에서 물결이 퍼진다. 화면 배치를 건드리지 않게 위에 따로 그린다
document.addEventListener('pointerdown', (event) => {
  const target = event.target.closest('button, .album, .skill, #quick > *');
  if (!target || target.disabled) return;
  const box = target.getBoundingClientRect();
  const wave = el('div', 'ripple');
  Object.assign(wave.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px', borderRadius: getComputedStyle(target).borderRadius });
  const size = Math.hypot(box.width, box.height) * 2;
  const circle = el('i');
  Object.assign(circle.style, { width: size + 'px', height: size + 'px', left: event.clientX - box.left - size / 2 + 'px', top: event.clientY - box.top - size / 2 + 'px' });
  wave.append(circle);
  (target.closest('dialog') || document.body).append(wave);
  setTimeout(() => wave.remove(), 650);
});
