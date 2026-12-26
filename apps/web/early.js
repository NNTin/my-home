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
  const chosen = at.searchParams.get('home');
  const url = chosen ? `/api/bootstrap?home=${encodeURIComponent(chosen)}` : '/api/bootstrap';
  const response = fetch(url, { redirect: 'manual' });
  response.catch(() => undefined);
  page.__myHomeEarly = { url, response };
})();
