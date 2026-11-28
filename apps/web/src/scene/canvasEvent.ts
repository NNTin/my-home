export const onCanvas = (event: Event) => event.target instanceof HTMLCanvasElement;

export function swallowNextClick() {
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.addEventListener(
    'pointerdown',
    () => window.removeEventListener('click', swallow, { capture: true }),
    { capture: true, once: true },
  );
}
