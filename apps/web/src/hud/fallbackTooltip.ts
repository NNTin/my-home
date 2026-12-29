import { Plain } from './fallbackPlain';

let tooltips = 0;

export class FallbackTooltip extends Plain {
  static override observedAttributes = ['label', 'text'];
  override role_ = 'button';
  private words = document.createElement('span');
  constructor() {
    super();
    this.words.id = `sk-fallback-tip-${++tooltips}`;
    this.words.className = 'fallback-tip';
    const show = (on: boolean) => {
      if (this.hasAttribute('open') === on) return;
      this.toggleAttribute('open', on);
      this.reveal();
      this.dispatchEvent(new CustomEvent('toggle', { detail: { open: on } }));
    };
    this.addEventListener('focus', () => show(true));
    this.addEventListener('focusout', (e) => {
      if (!(e.relatedTarget instanceof Node && this.contains(e.relatedTarget))) show(false);
    });
    this.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && show(true));
    this.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && show(false));
    this.addEventListener('click', (e) => e.target === this && show(!this.hasAttribute('open')));
    this.addEventListener('keydown', (e) => e.key === 'Escape' && show(false));
  }
  private reveal() {
    const open = this.hasAttribute('open');
    this.words.hidden = !open;
    for (const hint of this.querySelectorAll<HTMLElement>(':scope > [slot="hint"]'))
      hint.hidden = !open;
  }
  override sync() {
    super.sync();
    this.words.textContent = this.getAttribute('text') ?? '';
    if (!this.words.isConnected) this.append(this.words);
    this.setAttribute('aria-describedby', this.words.id);
    this.reveal();
  }
}
