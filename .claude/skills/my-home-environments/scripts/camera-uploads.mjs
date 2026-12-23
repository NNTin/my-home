export function parseMultipart(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType ?? '');
  const parts = {};
  if (!boundary || !body) return parts;
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  let start = body.indexOf(marker);
  while (start !== -1) {
    const next = body.indexOf(marker, start + marker.length);
    if (next === -1) break;
    const part = body.subarray(start + marker.length + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const name = /name="([^"]*)"/.exec(head)?.[1];
    if (name) {
      parts[name] = {
        type: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1],
        data: part.subarray(split + 4),
      };
    }
    start = next;
  }
  return parts;
}

export function metaOf(request) {
  const parts = parseMultipart(request.postDataBuffer(), request.headers()['content-type']);
  try {
    return JSON.parse(parts.meta?.data.toString('utf8') ?? '');
  } catch {
    return undefined;
  }
}

export function storedPhoto(homeId, id, meta) {
  const now = new Date().toISOString();
  const stored = { contentType: 'image/webp', width: 320, height: 240, byteSize: 1 };
  return {
    id,
    homeId,
    levelId: meta?.levelId ?? null,
    pose: meta?.pose,
    capturedRoomId: null,
    capturedRoomName: null,
    capturedRoomStatus: 'none',
    room: null,
    levelInModel: true,
    takenAt: meta?.takenAt ?? now,
    note: meta?.note ?? '',
    tags: meta?.tags ?? [],
    requestId: null,
    image: stored,
    thumbnail: stored,
    sensors: meta?.sensors ?? null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    purgeAt: null,
  };
}

const UPLOADS = /\/api\/homes\/[^/]+\/(photos|generated-images)$/;

export async function answeredShot(page, homeId, id) {
  const sent = {};
  await page.route(UPLOADS, (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const meta = metaOf(request);
    const render = new URL(request.url()).pathname.endsWith('/generated-images');
    sent[render ? 'render' : 'photo'] = meta;
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(render ? storedRender(homeId, meta) : storedPhoto(homeId, id, meta)),
    });
  });
  return sent;
}

export function storedRender(homeId, meta) {
  const params = meta?.params ?? {};
  const now = new Date().toISOString();
  return {
    id: `ai-00000000-0000-4000-8000-${String(Date.now()).slice(-12).padStart(12, '0')}`,
    homeId,
    version: 1,
    kind: 'model-render',
    status: 'approved',
    generator: 'my-home',
    prompt: '',
    template: null,
    model: null,
    generatorVersion: null,
    params,
    actor: 'owner',
    actorName: null,
    note: '',
    tags: [],
    supersedesId: null,
    sources: (meta?.sources ?? []).map((source) => ({ ...source, status: 'current' })),
    subjects: [],
    image: { contentType: 'image/webp', width: 1440, height: 1080, byteSize: 1 },
    thumbnail: { contentType: 'image/webp', width: 480, height: 360, byteSize: 1 },
    sha256: 'not-stored',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    purgeAt: null,
  };
}
