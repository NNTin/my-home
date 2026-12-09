import assert from 'node:assert/strict';
import { it } from 'node:test';
import { summarise } from './api-log-summary.mjs';

const pod = '[pod/my-home-api-1/api] ';
const asked = (id, url) =>
  `${pod}{"reqId":"${id}","req":{"method":"GET","url":"${url}"},"msg":"incoming request"}`;
const answered = (id, ms, time = 0) =>
  `${pod}{"reqId":"${id}","time":${time},"responseTime":${ms},"msg":"request completed"}`;

it('pairs each answer with its request, lists the slowest and sums them by path without the query', () => {
  const text = [
    asked('a', '/api/homes/home?x=1'),
    answered('a', 120.4),
    asked('b', '/api/homes/home'),
    answered('b', 30),
    asked('c', '/api/catalog/usage'),
    'not json',
    answered('c', 900),
    answered('unknown', 5000),
  ].join('\n');
  const lines = summarise(text, { slowest: 2 }).split('\n');
  assert.equal(lines[0], '3 requests answered');
  assert.match(lines[1] ?? '', / 900 ms GET \/api\/catalog\/usage$/);
  assert.match(lines[2] ?? '', / 120 ms GET \/api\/homes\/home$/);
  assert.equal(
    lines[3],
    'by path  GET /api/catalog/usage: 1 requests, 900 ms in all, worst 900 ms',
  );
  assert.equal(lines[4], 'by path  GET /api/homes/home: 2 requests, 150 ms in all, worst 120 ms');
});
