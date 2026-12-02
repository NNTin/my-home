import { latestWins } from '../scope/scope';
const on = (el: Element, name: string, value: boolean) => el.toggleAttribute(name, value);
const fire = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));
const isKey = (event: KeyboardEvent, ...keys: string[]) => keys.includes(event.key);

class Plain extends HTMLElement {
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

class FallbackButton extends Plain {
  static override observedAttributes = ['disabled', 'label', 'pressed', 'expanded', 'href'];
  override role_ = 'button';
  get pressed() {
    const p = this.getAttribute('pressed');
    return p !== null && p !== 'false';
  }
  set pressed(v: boolean | null | undefined) {
    if (v == null) this.removeAttribute('pressed');
    else this.setAttribute('pressed', v ? 'true' : 'false');
  }
  constructor() {
    super();
    this.addEventListener('keydown', (e) => {
      if (!isKey(e, ...(this.hasAttribute('href') ? ['Enter'] : [' ', 'Enter']))) return;
      e.preventDefault();
      this.click();
    });
    this.addEventListener('click', (e) => {
      if (this.disabled) return e.stopImmediatePropagation();
      if (this.getAttribute('type') === 'submit') this.closest('form')?.requestSubmit();
      const href = this.getAttribute('href');
      if (href !== null) queueMicrotask(() => e.defaultPrevented || location.assign(href));
    });
  }
  override sync() {
    this.role_ = this.hasAttribute('href') ? 'link' : 'button';
    this.setAttribute('role', this.role_);
    super.sync();
    const pressed = this.getAttribute('pressed');
    if (pressed !== null) this.setAttribute('aria-pressed', String(pressed !== 'false'));
    else this.removeAttribute('aria-pressed');
    const expanded = this.getAttribute('expanded');
    if (expanded !== null) this.setAttribute('aria-expanded', String(expanded !== 'false'));
    else this.removeAttribute('aria-expanded');
  }
  done() {}
  impact() {}
}

class FallbackIconButton extends FallbackButton {
  static override observedAttributes = ['disabled', 'label', 'pressed', 'href', 'icon'];
}

class FallbackBadge extends HTMLElement {
  static observedAttributes = ['shown', 'kind', 'count', 'label'];
  private own = false;
  get shown() {
    return this.hasAttribute('shown');
  }
  set shown(v: boolean) {
    on(this, 'shown', v);
  }
  connectedCallback() {
    this.own = this.hasAttribute('role') && !this.hasAttribute('data-fallback-role');
    this.sync();
  }
  attributeChangedCallback() {
    if (this.isConnected) this.sync();
  }
  private sync() {
    const count = this.getAttribute('count');
    const label = this.getAttribute('label');
    this.style.display = this.shown ? '' : 'none';
    if (count !== null) {
      if (!this.own) this.setAttribute('role', label ? 'img' : 'none');
      if (label) this.setAttribute('aria-label', label);
      if (label) this.removeAttribute('aria-hidden');
      else this.setAttribute('aria-hidden', 'true');
      this.dataset.count = count;
    } else if (!this.own)
      this.setAttribute('role', this.getAttribute('kind') === 'warn' ? 'alert' : 'status');
    if (!this.own) this.setAttribute('data-fallback-role', '');
  }
}

class FallbackToggle extends Plain {
  static override observedAttributes = ['disabled', 'label', 'checked'];
  override role_ = 'switch';
  get checked() {
    return this.hasAttribute('checked');
  }
  set checked(v: boolean) {
    on(this, 'checked', v);
  }
  constructor() {
    super();
    const flip = () => {
      if (this.disabled) return;
      this.checked = !this.checked;
      fire(this, 'change');
    };
    this.addEventListener('click', flip);
    this.addEventListener('keydown', (e) => {
      if (!isKey(e, ' ', 'Enter')) return;
      e.preventDefault();
      flip();
    });
  }
  override sync() {
    super.sync();
    this.setAttribute('aria-checked', String(this.checked));
  }
}

class FallbackCheckbox extends Plain {
  static override observedAttributes = ['disabled', 'label', 'checked'];
  override role_ = 'checkbox';
  get checked() {
    return this.hasAttribute('checked');
  }
  set checked(v: boolean) {
    on(this, 'checked', v);
  }
  constructor() {
    super();
    const flip = () => {
      if (this.disabled) return;
      this.checked = !this.checked;
      fire(this, 'change');
    };
    this.addEventListener('click', flip);
    this.addEventListener('keydown', (e) => {
      if (!isKey(e, ' ')) return;
      e.preventDefault();
      flip();
    });
  }
  override sync() {
    super.sync();
    this.setAttribute('aria-checked', String(this.checked));
  }
}

class FallbackSlider extends Plain {
  static override observedAttributes = ['disabled', 'label', 'value', 'min', 'max', 'step', 'unit'];
  override role_ = 'slider';
  private num(name: string, fallback: number) {
    const v = parseFloat(this.getAttribute(name) ?? '');
    return Number.isFinite(v) ? v : fallback;
  }
  get value() {
    return String(this.num('value', 50));
  }
  set value(v: string | number) {
    this.setAttribute('value', String(v));
  }
  get valueAsNumber() {
    return +this.value;
  }
  constructor() {
    super();
    this.addEventListener('keydown', (e) => {
      const step = this.num('step', 1);
      const delta = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step }[e.key];
      const edge = { Home: this.num('min', 0), End: this.num('max', 100) }[e.key];
      if ((delta === undefined && edge === undefined) || this.disabled) return;
      e.preventDefault();
      const next = edge ?? this.valueAsNumber + delta!;
      this.value = Math.min(this.num('max', 100), Math.max(this.num('min', 0), next));
      fire(this, 'input');
      fire(this, 'change');
    });
  }
  override sync() {
    super.sync();
    this.setAttribute('aria-valuenow', String(this.value));
    this.setAttribute('aria-valuetext', `${this.value}${this.getAttribute('unit') ?? '%'}`);
    this.setAttribute('aria-valuemin', String(this.num('min', 0)));
    this.setAttribute('aria-valuemax', String(this.num('max', 100)));
  }
}

class FallbackInput extends Plain {
  static override observedAttributes = ['disabled', 'label', 'placeholder', 'type'];
  input = document.createElement('input');
  get value() {
    return this.input.value;
  }
  set value(v: string) {
    this.input.value = v;
  }
  override connectedCallback() {
    if (!this.input.isConnected) this.append(this.input);
    this.sync();
  }
  override sync() {
    const label = this.getAttribute('label');
    if (label) this.input.setAttribute('aria-label', label);
    this.input.type = this.getAttribute('type') ?? 'text';
    this.input.placeholder = this.getAttribute('placeholder') ?? '';
    this.input.disabled = this.disabled;
  }
}

class FallbackTabs extends Plain {
  static override observedAttributes = ['label', 'selected'];
  private bar = document.createElement('span');
  private index = 0;
  private watch = new MutationObserver((list) => {
    if (list.some((m) => !this.bar.contains(m.target))) this.build();
  });
  get selected() {
    return this.index;
  }
  set selected(i: number) {
    this.index = i;
    this.build();
  }
  get value() {
    return this.options()[this.index]?.value ?? '';
  }
  private options() {
    return [...this.querySelectorAll('option')];
  }
  override connectedCallback() {
    this.setAttribute('role', 'tablist');
    if (!this.bar.isConnected) this.append(this.bar);
    this.index = +(this.getAttribute('selected') ?? this.index);
    this.watch.observe(this, { childList: true, subtree: true, characterData: true });
    this.build();
  }
  disconnectedCallback() {
    this.watch.disconnect();
  }
  override sync() {
    const label = this.getAttribute('label');
    if (label) this.setAttribute('aria-label', label);
  }
  private go(i: number) {
    const options = this.options();
    const option = options[i];
    if (!option) return;
    this.index = i;
    this.build();
    (this.bar.children[i] as HTMLElement).focus();
    this.dispatchEvent(
      new CustomEvent('change', {
        bubbles: true,
        detail: { index: i, value: option.value, label: option.textContent },
      }),
    );
  }
  private build() {
    this.sync();
    const options = this.options();
    for (const option of options) option.hidden = true;
    this.bar.replaceChildren(
      ...options.map((option, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(i === this.index));
        tab.tabIndex = i === this.index ? 0 : -1;
        tab.textContent = option.textContent;
        tab.addEventListener('click', () => i !== this.index && this.go(i));
        tab.addEventListener('keydown', (e) => {
          const n = options.length;
          const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[
            e.key
          ];
          if (to === undefined) return;
          e.preventDefault();
          this.go(to);
        });
        return tab;
      }),
    );
  }
}

class FallbackSegmented extends HTMLElement {
  static observedAttributes = ['value', 'label'];
  private row = document.createElement('span');
  private current = '';
  private watch = new MutationObserver((list) => {
    if (list.some((m) => !this.row.contains(m.target) && m.target !== this)) this.build();
  });
  get value() {
    return this.current;
  }
  set value(v: string) {
    this.setAttribute('value', v);
  }
  connectedCallback() {
    this.setAttribute('role', 'radiogroup');
    if (!this.row.isConnected) this.append(this.row);
    this.watch.observe(this, { childList: true, subtree: true, characterData: true });
    this.build();
  }
  disconnectedCallback() {
    this.watch.disconnect();
  }
  attributeChangedCallback() {
    if (this.isConnected) this.build();
  }
  private options() {
    return [...this.querySelectorAll('option')];
  }
  private pick(i: number, focus: boolean) {
    const option = this.options()[i];
    if (!option || option.disabled) return;
    this.setAttribute('value', option.value);
    if (focus) (this.row.children[i] as HTMLElement | undefined)?.focus();
    this.dispatchEvent(
      new CustomEvent('change', { bubbles: true, detail: { index: i, value: option.value } }),
    );
  }
  private build() {
    const label = this.getAttribute('label');
    if (label) this.setAttribute('aria-label', label);
    const options = this.options();
    for (const option of options) option.hidden = true;
    const wanted = this.getAttribute('value');
    const at = Math.max(
      0,
      options.findIndex((o) => o.value === wanted),
    );
    this.current = options[at]?.value ?? '';
    const name = (o: HTMLOptionElement) => o.getAttribute('label') || (o.textContent ?? '');
    const buttons = [...this.row.children] as HTMLButtonElement[];
    const same =
      buttons.length === options.length &&
      buttons.every(
        (b, i) =>
          b.dataset.value === options[i]!.value &&
          b.getAttribute('aria-label') === name(options[i]!),
      );
    if (!same)
      this.row.replaceChildren(
        ...options.map((option, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.value = option.value;
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-label', name(option));
          b.disabled = option.disabled;
          b.textContent = option.textContent;
          b.addEventListener('click', () => this.current !== option.value && this.pick(i, false));
          b.addEventListener('keydown', (e) => {
            const n = options.length;
            const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            const to =
              d !== undefined
                ? (i + d + n) % n
                : e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? n - 1
                    : -1;
            if (to < 0) return;
            e.preventDefault();
            this.pick(to, true);
          });
          return b;
        }),
      );
    [...this.row.children].forEach((b, i) => {
      b.setAttribute('aria-checked', String(i === at));
      (b as HTMLElement).tabIndex = i === at ? 0 : -1;
    });
  }
}

class FallbackToast extends Plain {
  private status = Object.assign(document.createElement('span'), { hidden: true });
  private readonly waits = latestWins();
  get open() {
    return this.status.textContent !== '';
  }
  static override observedAttributes = ['kind'];
  override connectedCallback() {
    this.sync();
    if (!this.status.isConnected) this.append(this.status);
  }
  override sync() {
    this.status.setAttribute('role', this.getAttribute('kind') === 'warn' ? 'alert' : 'status');
  }
  show(text?: string) {
    this.status.textContent = text ?? this.getAttribute('message') ?? '';
    this.status.hidden = !this.status.textContent;
    this.waits
      .start()
      .after((+(this.getAttribute('duration') ?? '') || 2.6) * 1000, () => this.hide());
  }
  hide() {
    this.waits.end();
    this.status.textContent = '';
    this.status.hidden = true;
  }
  disconnectedCallback() {
    this.waits.end();
  }
}

class FallbackPanel extends HTMLElement {
  static observedAttributes = ['shown', 'label', 'kind'];
  private own: boolean | undefined;
  get shown() {
    return this.hasAttribute('shown');
  }
  set shown(v: boolean) {
    on(this, 'shown', v);
  }
  connectedCallback() {
    this.own ??= this.hasAttribute('role');
    this.dataset.fallback = '';
    this.sync();
  }
  attributeChangedCallback() {
    if (this.isConnected) this.sync();
  }
  private sync() {
    const kind = this.getAttribute('kind');
    if (!this.own)
      this.setAttribute('role', kind === 'note' ? 'complementary' : (kind ?? 'region'));
    const label = this.getAttribute('label');
    if (label) this.setAttribute('aria-label', label);
    this.hidden = !this.shown;
  }
}

class FallbackFold extends HTMLElement {
  static observedAttributes = ['open'];
  get open() {
    return this.hasAttribute('open');
  }
  set open(v: boolean) {
    on(this, 'open', v);
  }
  constructor() {
    super();
    const flip = (e: Event) => {
      if (!(e.target as Element).closest?.('[slot=summary]')) return;
      e.preventDefault();
      this.open = !this.open;
      fire(this, 'toggle');
    };
    this.addEventListener('click', flip);
    this.addEventListener('keydown', (e) => isKey(e, ' ', 'Enter') && flip(e));
  }
  connectedCallback() {
    this.dataset.fallback = '';
    this.sync();
  }
  attributeChangedCallback() {
    if (this.isConnected) this.sync();
  }
  private sync() {
    const summary = this.querySelector(':scope > [slot=summary]');
    if (!summary) return;
    summary.setAttribute('role', 'button');
    (summary as HTMLElement).tabIndex = 0;
    summary.setAttribute('aria-expanded', String(this.open));
  }
}

class FallbackCard extends FallbackButton {
  static override observedAttributes = ['disabled', 'label', 'selected', 'href', 'description'];
  get selected() {
    const v = this.getAttribute('selected');
    return v !== null && v !== 'false';
  }
  set selected(v: boolean | null | undefined) {
    if (v == null) this.removeAttribute('selected');
    else this.setAttribute('selected', v ? 'true' : 'false');
  }
  override sync() {
    super.sync();
    const selected = this.getAttribute('selected');
    const link = this.hasAttribute('href');
    if (!link && selected !== null) this.setAttribute('aria-pressed', String(selected !== 'false'));
    if (link && selected !== null && selected !== 'false')
      this.setAttribute('aria-current', 'true');
    else this.removeAttribute('aria-current');
    const description = this.getAttribute('description');
    if (description) this.setAttribute('aria-description', description);
    else this.removeAttribute('aria-description');
  }
}

class FallbackCompass extends FallbackButton {}

class FallbackMap extends HTMLElement {
  connectedCallback() {
    this.dataset.fallback = '';
  }
  placed() {}
}

class FallbackPad extends HTMLElement {
  private knob = document.createElement('span');
  connectedCallback() {
    this.dataset.fallback = '';
    if (!this.knob.isConnected) this.append(this.knob);
  }
  move(dx: number, dy: number) {
    this.knob.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
  }
}

class FallbackShutter extends HTMLElement {
  connectedCallback() {
    this.dataset.fallback = '';
  }
}

class FallbackSheet extends HTMLElement {
  connectedCallback() {
    this.dataset.fallback = '';
  }
}

class FallbackStepper extends HTMLElement {
  static observedAttributes = ['step', 'total', 'label'];
  get total() {
    return Math.max(1, parseInt(this.getAttribute('total') ?? '', 10) || 1);
  }
  set total(v: number) {
    this.setAttribute('total', String(v));
  }
  get step() {
    return Math.max(1, Math.min(this.total, parseInt(this.getAttribute('step') ?? '', 10) || 1));
  }
  set step(v: number) {
    this.setAttribute('step', String(v));
  }
  connectedCallback() {
    this.dataset.fallback = '';
    this.setAttribute('role', 'status');
    this.sync();
  }
  attributeChangedCallback() {
    if (this.isConnected) this.sync();
  }
  private sync() {
    this.textContent = (this.getAttribute('label') ?? 'Step {n} of {total}')
      .replace('{n}', String(this.step))
      .replace('{total}', String(this.total));
  }
}

export const FALLBACKS: Record<string, CustomElementConstructor> = {
  'sakuga-button': FallbackButton,
  'sakuga-toggle': FallbackToggle,
  'sakuga-slider': FallbackSlider,
  'sakuga-checkbox': FallbackCheckbox,
  'sakuga-input': FallbackInput,
  'sakuga-tabs': FallbackTabs,
  'sakuga-toast': FallbackToast,
  'sakuga-icon-button': FallbackIconButton,
  'sakuga-badge': FallbackBadge,
  'sakuga-segmented': FallbackSegmented,
  'sakuga-panel': FallbackPanel,
  'sakuga-fold': FallbackFold,
  'sakuga-card': FallbackCard,
  'sakuga-sheet': FallbackSheet,
  'sakuga-compass': FallbackCompass,
  'sakuga-map': FallbackMap,
  'sakuga-pad': FallbackPad,
  'sakuga-shutter': FallbackShutter,
  'sakuga-stepper': FallbackStepper,
};

export function installFallback(registry: CustomElementRegistry = customElements): string[] {
  const defined: string[] = [];
  for (const [tag, element] of Object.entries(FALLBACKS)) {
    if (registry.get(tag)) continue;
    registry.define(tag, class extends element {});
    defined.push(tag);
  }
  return defined;
}
