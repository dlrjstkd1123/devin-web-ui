// 누를 때 퍼지는 물결
// 누른 자리에서 물결이 퍼진다. 화면 배치를 건드리지 않게 위에 따로 그린다
document.addEventListener('pointerdown', (event) => {
  const target = event.target.closest('button, .album, .skill, #quick > *');
  if (!target || target.disabled) return;
  const box = target.getBoundingClientRect();
  // 팝업(dialog) 안에서는 translate 때문에 position:fixed 의 기준이 화면이 아니라 팝업이다. 그대로 두면 물결이 팝업 위치만큼 오른쪽 아래로 밀려 보인다
  const host = target.closest('dialog');
  const origin = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
  const dx = host ? origin.left + host.clientLeft : 0, dy = host ? origin.top + host.clientTop : 0;
  const wave = el('div', 'ripple');
  Object.assign(wave.style, { left: box.left - dx + 'px', top: box.top - dy + 'px', width: box.width + 'px', height: box.height + 'px', borderRadius: getComputedStyle(target).borderRadius });
  const size = Math.hypot(box.width, box.height) * 2;
  const circle = el('i');
  Object.assign(circle.style, { width: size + 'px', height: size + 'px', left: event.clientX - box.left - size / 2 + 'px', top: event.clientY - box.top - size / 2 + 'px' });
  wave.append(circle);
  (target.closest('dialog') || document.body).append(wave);
  setTimeout(() => wave.remove(), 650);
});

// 큰 모달 닫기: 살짝 눌렸다가 통 튀어 오르고 아래로 떨어진다 (motion.css 의 dialog.closing)
const dropTimers = new WeakMap();
function stopDrop(modal) {
  clearTimeout(dropTimers.get(modal));
  modal.classList.remove('closing');
}
function dropClose(modal) {
  if (!modal.open || modal.classList.contains('closing')) return;
  modal.classList.add('closing');
  dropTimers.set(modal, setTimeout(() => {
    modal.close();
    getComputedStyle(modal).display; // 닫힌 모습을 먼저 확정해야 되돌아오는 움직임이 생기지 않는다
    modal.classList.remove('closing');
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 580));
}
