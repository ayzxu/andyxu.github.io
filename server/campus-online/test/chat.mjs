// End-to-end check of the chat, against `wrangler dev` running locally (see e2e.mjs):
//   node test/chat.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'ws://localhost:8787';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:5173';
// (a room none of the other tests use, so they can run at once)
const ROOM = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let visitors = 0;
async function join() {
  const ws = new WebSocket(`${BASE}/room/${ROOM}`, { headers: { Origin: ORIGIN, 'CF-Connecting-IP': `10.9.0.${++visitors}` } });
  const heard = [];
  const c = { ws, heard, closed: null, say: (m) => ws.send(JSON.stringify({ m })) };
  ws.onmessage = (e) => heard.push(JSON.parse(e.data));
  ws.onclose = (e) => (c.closed = e.code);
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  c.next = async (t, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) {
      const i = heard.findIndex((m) => m.t === t);
      if (i >= 0) return heard.splice(i, 1)[0];
    }
    throw new Error(`no "${t}" within ${ms} ms; heard ${JSON.stringify(heard)}`);
  };
  c.id = (await c.next('hi')).id;
  return c;
}

const [a, b] = [await join(), await join()];

// said by one, seen by both, the same
a.say('hey, want to play volleyball?');
for (const c of [a, b]) assert.deepEqual(await c.next('m'), { t: 'm', id: a.id, m: 'hey, want to play volleyball?' });

// tidied: one line, nothing hidden in it, and stars over the worst of it, for whoever said it as well
b.say('  good\n\n game \u202e\u200b!  ');
for (const c of [a, b]) assert.equal((await c.next('m')).m, 'good game !');
b.say('what the fuck');
for (const c of [a, b]) assert.equal((await c.next('m')).m, 'what the ****');
b.say('straight to the cockpit');
for (const c of [a, b]) assert.equal((await c.next('m')).m, 'straight to the cockpit');

// too much at once: the rest isn't passed on, and they're told; and in a while they can again
const c = await join();
for (let i = 0; i < 7; i++) c.say(`spam ${i}`);
await sleep(500);
assert.equal(a.heard.filter((m) => m.t === 'm' && m.id === c.id).length, 4);
assert.equal(c.heard.filter((m) => m.t === 'hush').length, 3);
assert.equal(c.closed, null);
await sleep(2100);
a.heard.length = 0;
c.say('sorry');
assert.equal((await a.next('m')).m, 'sorry');

// nothing to see in it, or not words at all: that's not what the page sends
for (const bad of ['\u200b\u3164', 7, { a: 1 }]) {
  const j = await join();
  j.say(bad);
  for (const end = Date.now() + 3000; j.closed === null && Date.now() < end; ) await sleep(10);
  assert.equal(j.closed, 1003);
}

for (const x of [a, b, c]) x.ws.close();
console.log('chat e2e: all good');
process.exit(0);
