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
