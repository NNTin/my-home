export const PROXY_TRIES = 2;

const NOT_PASSED_ON = new Set([
  'set-cookie',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
]);

const RESETS = new Set(['ECONNRESET', 'UND_ERR_SOCKET', 'EPIPE']);
const REPEATABLE = new Set(['GET', 'HEAD']);

export function causeOf(error) {
  const cause = error?.cause ?? error;
  const message = cause?.message ?? String(cause);
  return cause?.code ? `${message} (${cause.code})` : message;
}

async function fetched(url, init, { get, tries }) {
  const most = REPEATABLE.has(init.method) ? tries : 1;
  let failure;
  for (let attempt = 1; attempt <= most; attempt++) {
    try {
      const answer = await get(url, init);
      return { answer, body: Buffer.from(await answer.arrayBuffer()) };
    } catch (error) {
      failure = error;
      if (!RESETS.has(error?.cause?.code)) break;
    }
  }
  throw failure;
}

export async function answerWithoutCookies(
  route,
  headers,
  { get = fetch, tries = PROXY_TRIES, failed = () => {} } = {},
) {
  const request = route.request();
  try {
    const { answer, body } = await fetched(
      request.url(),
      { method: request.method(), headers, redirect: 'manual' },
      { get, tries },
    );
    const kept = {};
    answer.headers.forEach((value, name) => {
      if (!NOT_PASSED_ON.has(name)) kept[name] = value;
    });
    await route.fulfill({ status: answer.status, headers: kept, body });
  } catch (error) {
    const { pathname } = new URL(request.url());
    failed(`the check's proxy could not answer ${request.method()} ${pathname}: ${causeOf(error)}`);
    await route.abort();
  }
}
