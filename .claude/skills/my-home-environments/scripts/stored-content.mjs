export const STORED_VARIABLE = 'SCREENSHOT_STORED';

const GENERATED_FILE = /^\/api\/generated-images\/[^/]+\/(?:image|texture|thumbnail)$/;
const GENERATED_LIST = /^\/api\/homes\/[^/]+\/generated-images$/;
const PHOTO_REQUESTS = /^\/api\/homes\/[^/]+\/photo-requests$/;
const json = (status, body) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

export const withoutStore = (env = process.env) => env[STORED_VARIABLE] === 'none';

export function storedAnswer(method, url) {
  if (method !== 'GET' && method !== 'HEAD') return undefined;
  const { pathname } = new URL(url);
  if (GENERATED_LIST.test(pathname)) return json(200, { items: [], total: 0 });
  if (GENERATED_FILE.test(pathname))
    return json(404, { error: 'Not Found', message: 'no generated image in a visual-diff shot' });
  if (PHOTO_REQUESTS.test(pathname)) return json(200, { items: [] });
  return undefined;
}
