// 화면 위쪽에 잠깐 뜨는 알림. 어디서든 toast('내용', 'success' | 'error' | 'warning') 로 부른다.
const toast = (() => {
  const style = document.createElement('style');
  style.textContent = `
    #toasts { position:fixed; inset:16px 0 auto 0; margin:0 auto; padding:0; width:max-content; max-width:min(560px,92vw); height:auto; overflow:visible; border:0; background:transparent; }
    #toasts:popover-open { display:flex; flex-direction:column; align-items:center; gap:8px; }
    .toast { display:flex; gap:10px; padding:11px 18px; border-radius:12px; border:1px solid; color:#fff; font-weight:600; font-size:14px; white-space:pre-wrap; word-break:break-word; cursor:pointer; box-shadow:0 8px 24px #000a; transition:opacity .25s, translate .25s; animation:toastin .4s cubic-bezier(.34,1.8,.64,1); }
    .toast.success { background:#12391f; border-color:#4ade80; }
    .toast.error { background:#4a1414; border-color:#ff5c5c; }
    .toast.warning { background:#46300a; border-color:#ffa726; }
    .toast i.sd { margin:.4em 0 0; }
    .toast.gone { opacity:0; translate:0 -10px; }
    @keyframes toastin { from { opacity:0; translate:0 -18px; } }
    @media (prefers-reduced-motion:reduce) { .toast { animation:none; transition:none; } }
  `;
  document.head.append(style);
  const box = document.createElement('div');
  box.id = 'toasts';
  box.popover = 'manual'; // 모달보다 위에 뜨게 한다
  box.setAttribute('aria-live', 'polite');
  document.body.append(box);
  const icons = { success: '●', error: '✖', warning: '⚠' };

  return (message, type = 'success') => {
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    setText(item, `${icons[type] || ''} ${message}`);
    const remove = () => {
      item.classList.add('gone');
      setTimeout(() => {
        item.remove();
        if (!box.children.length && box.matches(':popover-open')) box.hidePopover();
      }, 250);
    };
    item.onclick = remove;
    box.append(item);
    // 모달을 연 뒤에도 가려지지 않도록 다시 맨 위로 올린다
    if (box.matches(':popover-open') && document.querySelector('dialog[open]')) box.hidePopover();
    if (!box.matches(':popover-open')) box.showPopover();
    setTimeout(remove, type === 'success' ? 4000 : 7000);
  };
})();
