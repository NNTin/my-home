import { createScope } from '../scope/scope';

export const onCanvas = (event: Event) => event.target instanceof HTMLCanvasElement;

export function swallowNextClick() {
  const next = createScope();
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
    next.end();
  };
  next.listen(window, 'click', swallow, { capture: true });
  next.listen(window, 'pointerdown', () => next.end(), { capture: true });
}
