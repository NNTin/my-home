export function recordClicks() {
  const name = (node) => {
    if (!(node instanceof Element)) return String(node?.nodeName ?? node);
    const root = node.getRootNode();
    const host = root instanceof ShadowRoot ? `${root.host.localName} > ` : '';
    const classes = [...node.classList].map((c) => `.${c}`).join('');
    return `${host}${node.localName}${node.id ? `#${node.id}` : ''}${classes}`;
  };
  const clicks = [];
  window.__myHomeClicks = clicks;
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    window.addEventListener(
      type,
      (event) => {
        clicks.push({
          type,
          at: Math.round(performance.now()),
          target: name(event.composedPath()[0]),
          url: location.pathname + location.search,
        });
      },
      { capture: true },
    );
  }
  window.addEventListener('click', (event) => {
    clicks.push({
      type: 'click done',
      at: Math.round(performance.now()),
      target: name(event.composedPath()[0]),
      prevented: event.defaultPrevented,
      url: location.pathname + location.search,
    });
  });
}

export function pageState(label) {
  const hosts = [...document.querySelectorAll('sakuga-button')].filter(
    (host) => host.textContent.trim() === label,
  );
  return {
    url: location.pathname + location.search,
    readyState: document.readyState,
    defined: customElements.get('sakuga-button') !== undefined,
    history: history.length,
    hosts: hosts.map((host) => {
      const inner = host.shadowRoot?.querySelector('.btn');
      return {
        href: host.getAttribute('href'),
        connected: host.isConnected,
        inner: inner ? inner.localName : 'none',
        innerHref: inner?.getAttribute('href') ?? null,
      };
    }),
    clicks: window.__myHomeClicks ?? null,
  };
}

const at = (click) => `${click.at} ms`;

export function readout(state) {
  const lines = [
    `page ${state.url}, ${state.readyState}, sakuga-button ${state.defined ? 'defined' : 'not defined'}, history ${state.history}`,
  ];
  if (!state.hosts.length) lines.push('no button with that label');
  for (const host of state.hosts)
    lines.push(
      `button href ${host.href ?? 'none'}, ${host.connected ? 'connected' : 'detached'}, inside: ${host.inner} href ${host.innerHref ?? 'none'}`,
    );
  if (state.clicks === null) lines.push('no click recorder');
  else if (!state.clicks.length) lines.push('no pointer or click event reached the page');
  for (const click of state.clicks ?? [])
    lines.push(
      `${at(click)} ${click.type} on ${click.target} at ${click.url}${click.prevented === undefined ? '' : click.prevented ? ', default prevented' : ', default kept'}`,
    );
  return lines;
}

export async function watchClicks(page, label) {
  await page.evaluate(recordClicks);
  return {
    async explain(passed) {
      if (passed) return;
      for (const line of readout(await page.evaluate(pageState, label)))
        console.log(`      ${line}`);
    },
  };
}
