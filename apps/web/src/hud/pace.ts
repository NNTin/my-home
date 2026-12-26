import { STATE_PREFIX } from '../published/states';
import { sakuga } from './sakuga';

export const ON_TWOS = 1 / 12;

const BOOT = `${STATE_PREFIX}boot`;
const VIEW = `${STATE_PREFIX}view`;

export const paceFor = (boot: string | null, view: string | null): number =>
  boot !== 'gone' || view === 'moving' ? ON_TWOS : 0;

export function paceEffects(): void {
  const fx = sakuga();
  if (!fx) return;
  const root = document.documentElement;
  const apply = () => {
    fx.pace = paceFor(root.getAttribute(BOOT), root.getAttribute(VIEW));
  };
  apply();
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: [BOOT, VIEW] });
}
