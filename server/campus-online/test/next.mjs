// End-to-end check of who's got next, against `wrangler dev`:
//   npx wrangler dev --port 8787 --var ALLOWED_ORIGINS:http://localhost:5173
//   node test/next.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'ws://localhost:8787';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:5173';
const [PENALTY, VOLLEY] = [0, 1];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;

async function visit() {
  const ws = new WebSocket(`${BASE}/room/2`, { headers: { Origin: ORIGIN, 'CF-Connecting-IP': `10.7.0.${++n}` } });
  const heard = [];
  const v = { ws, heard, id: 0, say: (m) => ws.send(JSON.stringify(m)) };
  ws.onmessage = (e) => heard.push(JSON.parse(e.data));
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  v.next = async (t, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) {
      const i = heard.findIndex((m) => m.t === t);
      if (i >= 0) return heard.splice(i, 1)[0];
    }
    throw new Error(`no "${t}"; heard ${JSON.stringify(heard)}`);
  };
  /** the line as last told, once it's settled */
  v.line = async (court) => {
    await sleep(120);
    const last = heard.filter((m) => m.t === 'next').at(-1);
    v.heard.splice(0, heard.length, ...heard.filter((m) => m.t !== 'next'));
    return last?.c.find((l) => l[0] === court)?.slice(1) ?? [[], []];
  };
  v.hi = await v.next('hi');
  v.id = v.hi.id;
  return v;
}

async function main() {
  const [a, b, c, d, e] = [await visit(), await visit(), await visit(), await visit(), await visit()];
  // one in line: everyone on campus is told, wherever they are; and asking twice keeps your place
  a.say({ n: PENALTY });
  assert.deepEqual(await e.line(PENALTY), [[a.id], []]);
  a.say({ n: PENALTY });
  // someone who comes later's told too
  const late = await visit();
  assert.deepEqual((await late.next('next')).c, [[PENALTY, [a.id], []]]);
  late.ws.close();
  // two's a game: the same match for both of them, and nobody else
  b.say({ n: PENALTY });
  const [ga, gb] = [await a.next('go'), await b.next('go')];
  assert.deepEqual(ga, gb);
  assert.deepEqual(ga.ids, [a.id, b.id]);
  assert.match(ga.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.deepEqual(await e.line(PENALTY), [[], [a.id, b.id]]);
  assert.equal(e.heard.some((m) => m.t === 'go'), false);
  // it's over, with nobody waiting: they're left to it (a rematch is theirs to ask for)
  a.say({ e: 1 });
  b.say({ e: 0 });
  assert.deepEqual(await e.line(PENALTY), [[], [a.id, b.id]]);
  // they're having another: nobody's brought on in the middle of it
  for (const v of [a, b]) v.say({ e: -1 });
  await sleep(60);
  c.say({ n: PENALTY });
  assert.deepEqual(await e.line(PENALTY), [[c.id], [a.id, b.id]]);
  c.say({ n: -1 });
  a.say({ e: 1 });
  b.say({ e: 0 });
  assert.deepEqual(await e.line(PENALTY), [[], [a.id, b.id]]);
  // someone's got next: the winner stays on, the loser's behind them in line
  c.say({ n: PENALTY });
  const gc = await c.next('go');
  assert.deepEqual(gc.ids, [a.id, c.id]);
  assert.notEqual(gc.code, ga.code);
  assert.equal((await a.next('go')).code, gc.code);
  assert.deepEqual(await e.line(PENALTY), [[b.id], [a.id, c.id]]);
  // four for volleyball: two needn't wait for the rest, but one can't start alone
  d.say({ n: VOLLEY });
  d.say({ g: 1 });
  assert.deepEqual(await e.line(VOLLEY), [[d.id], []]);
  e.say({ n: VOLLEY });
  assert.deepEqual(await a.line(VOLLEY), [[d.id, e.id], []]);
  e.say({ g: 1 });
  assert.deepEqual((await d.next('go')).ids, [d.id, e.id]);
  // thinking better of it, and leaving altogether
  b.say({ n: -1 });
  assert.deepEqual(await a.line(PENALTY), [[], [a.id, c.id]]);
  c.ws.close();
  assert.deepEqual(await a.line(PENALTY), [[], [a.id]]);
  // two at the chess table: everyone else sees the board, and whoever comes along later; till they're done
  const board = (n) => `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN${n} b 1`;
  d.say({ b: board('R') });
  d.say({ b: board('1') });
  for (const w of ['R', '1']) assert.deepEqual(await e.next('b'), { t: 'b', id: d.id, b: board(w) });
  assert.equal(d.heard.some((m) => m.t === 'b'), false);
  const boards = async () => {
    const v = await visit();
    const hi = v.hi.peers.find((p) => p[0] === d.id);
    v.ws.close();
    return hi[5];
  };
  assert.equal(await boards(), board('1'));
  d.say({ b: '' });
  assert.equal((await e.next('b')).b, '');
  assert.equal(await boards(), '');
  // and nonsense is shown out
  let closed = 0;
  b.ws.onclose = (x) => (closed = x.code);
  b.say({ n: 99 });
  for (let i = 0; i < 200 && !closed; i++) await sleep(10);
  assert.equal(closed, 1003);
  for (const v of [a, d, e]) v.ws.close();
  await sleep(100);
  console.log('next e2e: all good');
}
main().catch((x) => {
  console.error(x);
  process.exit(1);
});
