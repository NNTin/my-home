export const on = (el: Element, name: string, value: boolean) => el.toggleAttribute(name, value);

export class Plain extends HTMLElement {
  static observedAttributes = ['disabled', 'label'];
  role_ = '';
  get disabled() {
    return this.hasAttribute('disabled');
  }
  set disabled(v: boolean) {
    on(this, 'disabled', v);
  }
  connectedCallback() {
    if (this.role_) this.setAttribute('role', this.role_);
    this.dataset.fallback = '';
    this.sync();
  }
  attributeChangedCallback() {
    this.sync();
  }
  sync() {
    if (!this.role_) return;
    this.tabIndex = this.disabled ? -1 : 0;
    this.setAttribute('aria-disabled', String(this.disabled));
    const label = this.getAttribute('label');
    if (label) this.setAttribute('aria-label', label);
  }
}
