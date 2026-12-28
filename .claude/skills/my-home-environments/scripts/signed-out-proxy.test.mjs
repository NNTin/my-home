import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerWithoutCookies, causeOf, PROXY_TRIES } from './signed-out-proxy.mjs';

const URL_ASKED = 'https://preview.example/assets/model-layer-abc.js';

function fakeRoute(method = 'GET') {
  const route = {
    fulfilled: [],
    aborted: 0,
    request: () => ({ url: () => URL_ASKED, method: () => method }),
    fulfill: async (answer) => void route.fulfilled.push(answer),
    abort: async () => void (route.aborted += 1),
  };
  return route;
}

const answer = (status = 200) => ({
  status,
  headers: new Headers({
    'content-type': 'text/javascript',
    'set-cookie': 'edge=1',
    'content-length': '5',
  }),
  arrayBuffer: async () => new TextEncoder().encode('code;').buffer,
});

const failure = (code, message) =>
  new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) });

const dropped = () => failure('UND_ERR_SOCKET', 'other side closed');

async function ask(route, failures, failed = []) {
  let asked = 0;
  await answerWithoutCookies(
    route,
    {},
    {
      get: async () => {
        asked += 1;
        if (asked <= failures.length) throw failures[asked - 1];
        return answer();
      },
      failed: (line) => failed.push(line),
    },
  );
  return asked;
}

describe("the signed-out check's own proxy", () => {
  it('asks again when the connection drops before an answer, as a browser does, and passes the answer on', async () => {
    const route = fakeRoute();
    const asked = [];
    const failed = [];
    await answerWithoutCookies(
      route,
      { authorization: 'Bearer x' },
      {
        get: async (url, init) => {
          asked.push({ url, init });
          if (asked.length === 1) throw dropped();
          return answer();
        },
        failed: (line) => failed.push(line),
      },
    );
    assert.equal(asked.length, 2);
    assert.deepEqual(asked[1], {
      url: URL_ASKED,
      init: { method: 'GET', headers: { authorization: 'Bearer x' }, redirect: 'manual' },
    });
    assert.equal(route.aborted, 0);
    assert.deepEqual(failed, []);
    assert.equal(route.fulfilled.length, 1);
    const [{ status, headers, body }] = route.fulfilled;
    assert.equal(status, 200);
    assert.deepEqual(headers, { 'content-type': 'text/javascript' });
    assert.equal(body.toString(), 'code;');
  });

  it('names the cause when every try fails, and only then aborts the request', async () => {
    const route = fakeRoute();
    let asked = 0;
    const failed = [];
    await answerWithoutCookies(
      route,
      {},
      {
        get: async () => {
          asked += 1;
          throw dropped();
        },
        failed: (line) => failed.push(line),
      },
    );
    assert.equal(asked, PROXY_TRIES);
    assert.equal(route.aborted, 1);
    assert.deepEqual(route.fulfilled, []);
    assert.deepEqual(failed, [
      "the check's proxy could not answer GET /assets/model-layer-abc.js: other side closed (UND_ERR_SOCKET)",
    ]);
  });

  it('asks again when the body breaks off, and passes on an answer the edge gave, whatever its status', async () => {
    const route = fakeRoute();
    let asked = 0;
    await answerWithoutCookies(
      route,
      {},
      {
        get: async () => {
          asked += 1;
          if (asked === 1)
            return { ...answer(), arrayBuffer: async () => Promise.reject(dropped()) };
          return answer(502);
        },
      },
    );
    assert.equal(asked, 2);
    assert.equal(route.aborted, 0);
    assert.equal(route.fulfilled[0].status, 502);
  });

  it('asks a GET or a HEAD once more after each kind of reset', async () => {
    const resets = [
      ['ECONNRESET', 'read ECONNRESET'],
      ['UND_ERR_SOCKET', 'other side closed'],
      ['EPIPE', 'write EPIPE'],
    ];
    for (const [code, message] of resets) {
      for (const method of ['GET', 'HEAD']) {
        const route = fakeRoute(method);
        assert.equal(await ask(route, [failure(code, message)]), 2, `${method} after ${code}`);
        assert.equal(route.aborted, 0);
        assert.equal(route.fulfilled.length, 1);
      }
    }
  });

  it('does not ask again after a failure that is no reset, and names its cause', async () => {
    const others = [
      [
        failure('ENOTFOUND', 'getaddrinfo ENOTFOUND preview.example'),
        'getaddrinfo ENOTFOUND preview.example (ENOTFOUND)',
      ],
      [
        failure('UND_ERR_CONNECT_TIMEOUT', 'Connect Timeout Error'),
        'Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)',
      ],
      [new TypeError('fetch failed'), 'fetch failed'],
    ];
    for (const [error, cause] of others) {
      const route = fakeRoute();
      const failed = [];
      assert.equal(await ask(route, [error], failed), 1, cause);
      assert.equal(route.aborted, 1);
      assert.deepEqual(route.fulfilled, []);
      assert.deepEqual(failed, [
        `the check's proxy could not answer GET /assets/model-layer-abc.js: ${cause}`,
      ]);
    }
  });

  it('does not ask a POST again, even after a reset', async () => {
    const route = fakeRoute('POST');
    assert.equal(await ask(route, [failure('ECONNRESET', 'read ECONNRESET')]), 1);
    assert.equal(route.aborted, 1);
  });

  it('tells a failure without a cause by its message', () => {
    assert.equal(causeOf(new Error('Route is already handled!')), 'Route is already handled!');
    assert.equal(causeOf('gone'), 'gone');
  });
});
