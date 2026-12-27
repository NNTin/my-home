let tips = 0;
const shown = new WeakMap<HTMLElement, HTMLElement>();

export function mirrorAria(el: HTMLElement, name: 'pressed' | 'expanded') {
  const value = el.getAttribute(name);
  if (value !== null) el.setAttribute(`aria-${name}`, String(value !== 'false'));
  else el.removeAttribute(`aria-${name}`);
}

function listen(el: HTMLElement) {
  const hint = (on: boolean) => {
    const tip = shown.get(el);
    if (tip) tip.hidden = !on;
  };
  el.addEventListener('focus', () => hint(true));
  el.addEventListener('blur', () => hint(false));
  el.addEventListener('pointerenter', () => hint(true));
  el.addEventListener('pointerleave', () => hint(false));
  el.addEventListener('keydown', (e) => e.key === 'Escape' && hint(false));
}

export function syncTip(el: HTMLElement) {
  const text = el.getAttribute('tip');
  let tip = shown.get(el);
  if (!text) {
    tip?.remove();
    shown.delete(el);
    el.removeAttribute('aria-describedby');
    return;
  }
  if (!tip) {
    tip = document.createElement('span');
    tip.id = `sk-tip-${++tips}`;
    tip.setAttribute('role', 'tooltip');
    tip.hidden = document.activeElement !== el;
    if (!el.dataset.tips) listen(el);
    el.dataset.tips = '';
    el.append(tip);
    shown.set(el, tip);
  }
  tip.textContent = text;
  el.setAttribute('aria-describedby', tip.id);
}
