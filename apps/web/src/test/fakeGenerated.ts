import { GeneratedImage, GeneratedImageStatus, generatedImageMove } from '@my-home/shared';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const refusal = (status: number, error: string, message: string, extra: object = {}) =>
  json({ statusCode: status, error, message, ...extra }, status);

interface GeneratedRequest {
  item: GeneratedImage | undefined;
  id: string;
  action: string;
  body: Record<string, unknown> | undefined;
  actor: 'owner' | 'agent';
  at: string;
  retentionMs: number;
}

const refused = (item: GeneratedImage, { action, body, actor }: GeneratedRequest) => {
  if (actor === 'agent' && (action !== 'PATCH' || body?.status !== undefined)) {
    return refusal(403, 'Forbidden', 'Only the owner approves');
  }
  if (action !== 'PATCH') return undefined;
  const status = GeneratedImageStatus.optional().parse(body?.status);
  const stale = body?.version !== item.version;
  if (stale || (status && generatedImageMove(item, status))) {
    return refusal(409, 'Conflict', 'stale', {
      currentVersion: item.version,
      conflicts: [stale ? 'version' : 'status'],
    });
  }
  return undefined;
};

export function fakeGeneratedImage(
  generated: Map<string, GeneratedImage>,
  request: GeneratedRequest,
): Response {
  const { item, id, action, body, at, retentionMs } = request;
  if (!item) return refusal(404, 'Not Found', `"${id}" not found`);
  const refusedWith = refused(item, request);
  if (refusedWith) return refusedWith;
  if (action === 'purge') {
    generated.delete(id);
    return new Response(null, { status: 204 });
  }
  const patch: Record<string, object> = {
    PATCH: body ?? {},
    DELETE: { deletedAt: at, purgeAt: new Date(Date.parse(at) + retentionMs).toISOString() },
    restore: { deletedAt: null, purgeAt: null },
  };
  const updated = GeneratedImage.parse({
    ...item,
    ...patch[action],
    version: item.version + 1,
    updatedAt: at,
  });
  generated.set(id, updated);
  return json(updated);
}
