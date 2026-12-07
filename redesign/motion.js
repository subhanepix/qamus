// Qamus Mac — Compositor-only view and panel transitions (transform & opacity only).
(() => {
  const reducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function pulseEnter(el) {
    if (!el || reducedMotion()) return;
    el.classList.remove('enter-fade');
    window.requestAnimationFrame(() => {
      if (!el.isConnected || reducedMotion()) return;
      el.classList.add('enter-fade');
    });
  }

  function observePanel(id, getTarget) {
    const root = document.getElementById(id);
    if (!root) return;
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued || reducedMotion()) return;
      queued = true;
      window.requestAnimationFrame(() => {
        queued = false;
        const target = getTarget ? getTarget(root) : root.firstElementChild;
        if (target) pulseEnter(target);
      });
    });
    observer.observe(root, { childList: true });
  }

  function init() {
    observePanel('view', el =>
      el.querySelector('.desk-page, .reader-wrap, .book-reader, .lib-page, .composer-page, .review-page, .learn-page, .history-page, .sg-page')
      || el.firstElementChild
    );
    observePanel('insp', el =>
      el.querySelector('.hw-head, .insp-empty, .state-empty, .state-loading') || el.firstElementChild
    );
    observePanel('grammar-tray', el =>
      el.hidden ? null : el.querySelector('.gt-inner') || el.firstElementChild
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
