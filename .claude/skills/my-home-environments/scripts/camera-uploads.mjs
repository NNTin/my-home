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
