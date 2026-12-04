import { url } from 'virtual:sakuga-element/colour-wheel';
import { sakuga } from '../hud/sakuga';

const TAG = 'sakuga-colour-wheel';
let loading: Promise<void> | undefined;

export function loadElement(): Promise<void> {
  if (!sakuga() || customElements.get(TAG)) return Promise.resolve();
  loading ??= new Promise<void>((resolve) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
  return loading;
}
