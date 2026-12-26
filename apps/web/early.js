(() => {
  const page = globalThis;
  const { document } = page;
  const at = new URL(page.location.href);
  if (at.pathname !== '/' || at.searchParams.get('android') === 'measure') return;
  const listed = (name) => JSON.parse(document.currentScript?.dataset[name] ?? '[]');
  const preload = (href, rel, as) => {
    const link = document.createElement('link');
    link.rel = rel;
    if (as) link.as = as;
    link.crossOrigin = '';
    link.href = href;
    document.head.append(link);
  };
  for (const href of listed('chunks')) preload(href, 'modulepreload');
  for (const href of listed('styles')) preload(href, 'preload', 'style');
  const ask = (url) => {
    const answer = fetch(url, { redirect: 'manual' });
    answer.catch(() => undefined);
    return answer;
  };
  const started = (id) => {
    const url = `/api/homes/${encodeURIComponent(id)}`;
    return { url, response: ask(url) };
  };
  const homes = ask('/api/homes');
  const chosen = at.searchParams.get('home');
  const home = chosen
    ? Promise.resolve(started(chosen))
    : homes
        .then((answer) => (answer.ok ? answer.clone().json() : undefined))
        .then((list) => {
          const first = list?.items?.[0]?.id;
          return typeof first === 'string' ? started(first) : undefined;
        })
        .catch(() => undefined);
  page.__myHomeEarly = { homes, home };
})();
