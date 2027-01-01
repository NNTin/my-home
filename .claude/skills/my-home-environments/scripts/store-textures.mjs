const SERVED_LIST = /^\/api\/homes\/[^/]+\/generated-images$/;
const TEXTURE_FILE = /^\/api\/generated-images\/([^/]+)\/texture$/;

export function namedTextureIds(value, into = new Set()) {
  if (Array.isArray(value)) for (const item of value) namedTextureIds(item, into);
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      if (key === 'textureImageId' && typeof item === 'string') into.add(item);
      else namedTextureIds(item, into);
    }
  return into;
}

export const servedTextureIds = (pages) =>
  new Set(
    pages
      .flatMap((page) => (Array.isArray(page?.items) ? page.items : []))
      .filter((image) => image.kind === 'texture' && image.deletedAt === null)
      .map((image) => image.id),
  );

const arrived = (answer) =>
  answer !== undefined && answer.status === 200 && /^image\//.test(answer.type);

export function storeTextureVerdict({ named, served, answers }) {
  const expected = [...named].filter((id) => served.has(id)).sort();
  const failed = expected.filter((id) => !arrived(answers.get(id)));
  const why = (id) => {
    const answer = answers.get(id);
    return answer
      ? `${id}: ${answer.status} ${answer.type || 'no type'}`
      : `${id}: never asked for`;
  };
  return {
    expected,
    failed,
    detail: (failed.length > 0 ? failed.map(why) : expected).join(', '),
  };
}

const textureOf = (url) => {
  const file = TEXTURE_FILE.exec(new URL(url).pathname)?.[1];
  return file === undefined ? undefined : decodeURIComponent(file);
};

export function watchStoreTextures(page) {
  const named = new Set();
  const lists = [];
  const answers = new Map();
  const reading = [];
  const verdict = () => storeTextureVerdict({ named, served: servedTextureIds(lists), answers });
  const read = async (response) => {
    const { pathname } = new URL(response.url());
    const type = response.headers()['content-type'] ?? '';
    const file = textureOf(response.url());
    if (file !== undefined) return void answers.set(file, { status: response.status(), type });
    if (!pathname.startsWith('/api/') || !type.includes('json')) return;
    const body = await response.json().catch(() => undefined);
    if (SERVED_LIST.test(pathname)) lists.push(body);
    else namedTextureIds(body, named);
  };
  page.on('response', (response) => void reading.push(read(response)));
  return {
    verdict,
    async settled(timeout) {
      await Promise.all(reading);
      const missing = verdict().expected.filter((id) => !answers.has(id));
      await Promise.all(
        missing.map((id) =>
          page
            .waitForResponse((response) => textureOf(response.url()) === id, { timeout })
            .catch(() => undefined),
        ),
      );
      await Promise.all(reading);
      return verdict();
    },
  };
}
