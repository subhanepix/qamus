// Movement is for orientation only: a page arriving after you navigate. Nothing moves on a word click,
// while scrolling, or when a screen redraws in place. Transform and opacity only, so it stays on the compositor.
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function arrive(el) {
  if (!el?.animate || still()) return;
  el.animate(
    [{ opacity: 0, transform: 'translate3d(0, 6px, 0)' }, { opacity: 1, transform: 'none' }],
    { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
  );
}

// Opening the word panel beside a book page shifts the page. Let it travel there, so you never lose the word you clicked.
export function glideFrom(el, change) {
  const a = el?.getBoundingClientRect();
  change();
  if (!a || !el.animate || still()) return;
  const b = el.getBoundingClientRect();
  if (Math.abs(a.left - b.left) < 2 || !b.width) return;
  el.animate(
    [{ transformOrigin: '0 0', transform: `translate3d(${a.left - b.left}px, 0, 0) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }],
    { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
  );
}
