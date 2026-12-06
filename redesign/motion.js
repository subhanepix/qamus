// Qamus Studio — GPU-accelerated 3D perspective tilt, specular refraction, & spring choreography.
// Strictly composited (transform, opacity, CSS custom properties on hovered card) and honors prefers-reduced-motion.

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SHEEN_SEL = '.bento-card, .bento-resume, .studio-search, .book-card, .weak-card, .folder-card, .hw-hero-card, .card, .big-search, .tile';
const TILT_SEL = '.book-card, .bento-resume, .card';

let activeEl = null;
let rafId = 0;
let pendingX = 0;
let pendingY = 0;

function clearEffects(el) {
  if (!el) return;
  el.style.removeProperty('--mx');
  el.style.removeProperty('--my');
  el.style.removeProperty('--rx');
  el.style.removeProperty('--ry');
}

document.addEventListener('pointermove', e => {
  if (reduced() || e.pointerType === 'touch') return;
  const target = e.target instanceof Element ? e.target.closest(SHEEN_SEL) : null;
  if (!target) {
    if (activeEl) { clearEffects(activeEl); activeEl = null; }
    return;
  }
  if (activeEl && activeEl !== target) clearEffects(activeEl);
  activeEl = target;
  pendingX = e.clientX;
  pendingY = e.clientY;
  if (!rafId) {
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!activeEl) return;
      const r = activeEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const nx = (pendingX - r.left) / r.width;
        const ny = (pendingY - r.top) / r.height;
        activeEl.style.setProperty('--mx', (nx * 100).toFixed(1) + '%');
        activeEl.style.setProperty('--my', (ny * 100).toFixed(1) + '%');

        if (activeEl.matches(TILT_SEL)) {
          const rx = ((0.5 - ny) * 3.8).toFixed(2) + 'deg';
          const ry = ((nx - 0.5) * 4.2).toFixed(2) + 'deg';
          activeEl.style.setProperty('--rx', rx);
          activeEl.style.setProperty('--ry', ry);
        }
      }
    });
  }
}, { passive: true });

document.addEventListener('pointerleave', () => {
  if (activeEl) { clearEffects(activeEl); activeEl = null; }
}, { passive: true });

// Crisp GPU entrance transitions when routes, inspector panels, or grammar sheet update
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
    const head = el.querySelector('h1, h2, .hw-word, .gt-word, .card, .book-grid, .vocab-list, .tx-list, .learn-page, .bento-grid');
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

// Tactile spring pop on save / grade actions
document.addEventListener('click', e => {
  if (reduced()) return;
  const btn = e.target instanceof Element ? e.target.closest('.save-mini, .btn.saved, .grade, .qt-dot') : null;
  if (!btn) return;
  btn.classList.remove('spring-pop');
  void btn.offsetWidth;
  btn.classList.add('spring-pop');
}, { passive: true });
