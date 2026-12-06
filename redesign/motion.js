// Qamus Desk — GPU-accelerated micro-choreography & optical specular sheen.
// Strictly composited (transform, opacity, CSS custom properties on hovered card) and honors prefers-reduced-motion.

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 1. Delegated GPU pointer specular sheen across interactive surfaces
const SHEEN_SEL = '.tile, .book-card, .weak-card, .folder-card, .big-search, .learn-card, .card';
let activeEl = null;
let rafId = 0;
let pendingX = 0;
let pendingY = 0;

function clearSheen(el) {
  if (!el) return;
  el.style.removeProperty('--mx');
  el.style.removeProperty('--my');
}

document.addEventListener('pointermove', e => {
  if (reduced() || e.pointerType === 'touch') return;
  const target = e.target instanceof Element ? e.target.closest(SHEEN_SEL) : null;
  if (!target) {
    if (activeEl) { clearSheen(activeEl); activeEl = null; }
    return;
  }
  if (activeEl && activeEl !== target) clearSheen(activeEl);
  activeEl = target;
  pendingX = e.clientX;
  pendingY = e.clientY;
  if (!rafId) {
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!activeEl) return;
      const r = activeEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const x = ((pendingX - r.left) / r.width * 100).toFixed(1) + '%';
        const y = ((pendingY - r.top) / r.height * 100).toFixed(1) + '%';
        activeEl.style.setProperty('--mx', x);
        activeEl.style.setProperty('--my', y);
      }
    });
  }
}, { passive: true });

document.addEventListener('pointerleave', () => {
  if (activeEl) { clearSheen(activeEl); activeEl = null; }
}, { passive: true });

// 2. Crisp GPU entrance transitions when routes, inspector panels, or grammar tray update
function pulseEnter(el) {
  if (!el || reduced()) return;
  el.classList.remove('enter-fade');
  void el.offsetWidth;
  el.classList.add('enter-fade');
}

function attachObserver(id, check) {
  const el = document.getElementById(id);
  if (!el) return;
  let lastSig = '';
  const mo = new MutationObserver(() => {
    if (reduced()) return;
    if (check && !check(el)) return;
    // Only animate when top-level heading/state changes significantly, not on minor typing
    const head = el.querySelector('h1, h2, .hw-word, .gt-word, .card, .book-grid, .vocab-list, .tx-list, .learn-page');
    const sig = (head?.textContent || '').slice(0, 28) + '|' + el.children.length;
    if (sig !== lastSig) {
      lastSig = sig;
      pulseEnter(el);
    }
  });
  mo.observe(el, { childList: true });
}

attachObserver('view');
attachObserver('insp');
attachObserver('grammar-tray', el => !el.hidden);

// 3. Tactile spring feedback on bookmark / save actions
document.addEventListener('click', e => {
  if (reduced()) return;
  const btn = e.target instanceof Element ? e.target.closest('.save-mini, .btn.saved, .grade') : null;
  if (!btn) return;
  btn.classList.remove('spring-pop');
  void btn.offsetWidth;
  btn.classList.add('spring-pop');
}, { passive: true });
