// 전체화면, 중지, 보내기
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
document.onfullscreenchange = () => { $('full').replaceChildren(icon('expand'), document.fullscreenElement ? '전체화면 해제' : '전체화면'); };
document.onfullscreenchange();
$('stop').onclick = () => post('cancel');
// 작업 중 Ctrl+C 는 중지. 글자를 골라 둔 상태면 평소처럼 복사하고, CLI 터미널 안에서는 터미널이 처리한다
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.shiftKey || e.altKey || e.code !== 'KeyC' || e.repeat || $('stop').disabled) return; // code: 한글 입력 상태에서도 잡힌다
  const box = e.target;
  if (box.closest?.('#terminal') || String(window.getSelection()) || box.selectionStart !== box.selectionEnd) return;
  e.preventDefault();
  post('cancel');
});
$('form').onsubmit = async (event) => {
  event.preventDefault();
  const text = $('input').value.trim();
  if (!text || busy || (sid && !ready) || $('start').disabled) return;
  $('input').value = '';
  closeSlash();
  if (!sid && !(await startChat())) { $('input').value = text; return; }
  const files = attachedText();
  clearAttached();
  if (!(await post('prompt', { text: text + files }))) { $('input').value = text; for (const m of files.matchAll(/^- (.+)$/gm)) attach(m[1]); }
};
