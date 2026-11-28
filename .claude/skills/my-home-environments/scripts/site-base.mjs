export function siteBase(env = process.env) {
  const base = env.SITE_BASE;
  if (!base)
    throw new Error('SITE_BASE is not set: run the script through with-site-token.sh, or set it.');
  if (new URL(base).hostname === '127.0.0.1')
    throw new Error(
      `SITE_BASE=${base} is refused: Vite listens on localhost only, use SITE_BASE=http://localhost:<port>.`,
    );
  return base;
}
