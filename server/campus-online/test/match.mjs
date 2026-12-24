// End-to-end check of a match room (two people's penalties), against `wrangler dev`:
//   npx wrangler dev --port 8787 --var ALLOWED_ORIGINS:http://localhost:5173
//   node test/match.mjs         (GRACE=1 also waits for a dropped player's place to be given up, and for a match nobody came to, ~1 min)
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'ws://localhost:8787';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:5173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const madeUp = () => Array.from({ length: 6 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
const [PENALTY, VOLLEY, TENNIS] = [0, 1, 3];
/** A match's code, had as anyone has one: two get in line for a game, and the room sends them to it */
async function newCode(court = PENALTY) {
  const line = await Promise.all(
    [1, 2].map(async () => {
      const ws = new WebSocket(`${BASE}/room/0`, { headers: { Origin: ORIGIN, 'CF-Connecting-IP': `10.8.${Math.floor(people / 250)}.${++people % 250}` } });
      const go = new Promise((ok) => (ws.onmessage = (e) => JSON.parse(e.data).t === 'go' && ok(JSON.parse(e.data).code)));
      await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
      ws.send(JSON.stringify({ n: court }));
      return { ws, go };
    }),
  );
  if (court === VOLLEY) {
    await sleep(100);
    line[0].ws.send(JSON.stringify({ g: 1 }));
  }
  const code = await Promise.race([line[0].go, sleep(3000).then(() => assert.fail('never sent to a match'))]);
  for (const { ws } of line) ws.close();
  await sleep(50);
  return code;
}
let people = 0;
const token = () => `tester-${process.pid}-${++people}`;

function join(code, me = token(), origin = ORIGIN, more = '') {
  const ws = new WebSocket(`${BASE}/match/${code}?me=${me}${more}`, { headers: { Origin: origin } });
  const heard = [];
  const c = { ws, me, heard, closed: null, say: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
  ws.onmessage = (e) => heard.push(e.data === 'pong' ? { t: 'pong' } : JSON.parse(e.data));
  ws.onclose = (e) => (c.closed = e.code);
  c.ready = new Promise((ok, no) => {
    ws.onopen = () => ok();
    ws.onerror = (e) => no(e);
  });
  c.next = async (t, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const i = heard.findIndex((m) => m.t === t);
      if (i >= 0) return heard.splice(i, 1)[0];
      await sleep(5);
    }
    throw new Error(`no "${t}" within ${ms} ms; heard ${JSON.stringify(heard)}`);
  };
  return c;
}

async function main() {
  // only a proper code, a proper token, and from a page that's allowed
  for (const bad of ['abc234', 'ABC', 'ABCDE0', 'ABCDEFG']) await assert.rejects(join(bad).ready, bad);
  const code = await newCode();
  await assert.rejects(join(code, 'x').ready, 'a token too short');
  await assert.rejects(join(code, token(), 'https://evil.example').ready);
  // and only one the campus's room gave out
  for (let i = 0; i < 5; i++) await assert.rejects(join(madeUp()).ready, 'a code nobody was given');

  // the first one in waits; the second, and they're both told
  const a = join(code);
  await a.ready;
  assert.deepEqual(await a.next('duel'), { t: 'duel', me: 0, here: [true, false], game: 0, kicks: ['', ''] });
  const b = join(code);
  await b.ready;
  assert.deepEqual(await b.next('duel'), { t: 'duel', me: 1, here: [true, true], game: 0, kicks: ['', ''] });
  assert.deepEqual((await a.next('duel')).here, [true, true]);
  // a third is told there's no room
  const c = join(code);
  await c.ready;
  await c.next('full');
  // a ping's answered
  a.say('ping');
  await a.next('pong');

  // what one says the other hears, checked and clamped, and it isn't echoed
  a.say({ t: 'kick', k: 0, shot: [3, 4, -22, 0.5, 2.5, 1.2, 0.5], chip: 0, hot: 1, more: 'x' });
  assert.deepEqual(await b.next('kick'), { t: 'kick', k: 0, shot: [3, 4, -22, 0.5, 2.5, 1.2, 0.5], chip: 0, hot: 1 });
  b.say({ t: 'dive', k: 0, d: [0, 1, 99, 1.2, 0.4, 1.35], at: 0.1 });
  assert.equal((await a.next('dive')).d[2], 3.6);
  // the result: only the keeper's counts, and only of this kick
  a.say({ t: 'res', k: 0, v: 'goal' });
  b.say({ t: 'res', k: 1, v: 'saved' });
  b.say({ t: 'res', k: 0, v: 'goal' });
  assert.equal((await a.next('res')).v, 'goal');
  b.say({ t: 'res', k: 0, v: 'saved' });
  a.say({ t: 'res', k: 1, v: 'saved' });
  await b.next('res');
  await sleep(150);
  assert.equal(b.heard.filter((m) => m.t === 'res').length, 0, 'your own kick isn’t yours to call');

  // dropped out: the other's told, and they come back to their own place, the score as it was
  b.ws.close(3000);
  await a.next('away');
  const b2 = join(code, b.me);
  await b2.ready;
  assert.deepEqual(await b2.next('duel'), { t: 'duel', me: 1, here: [true, true], game: 0, kicks: ['g', 's'] });
  assert.deepEqual((await a.next('duel')).kicks, ['g', 's']);

  // another one: when they've both asked
  a.say({ t: 'again' });
  await b2.next('again');
  b2.say({ t: 'again' });
  for (const p of [a, b2]) assert.deepEqual(await p.next('duel'), { t: 'duel', me: p === a ? 0 : 1, here: [true, true], game: 1, kicks: ['', ''] });
  // (and it's the other's turn to go first: so the first is the one to call it)
  b2.say({ t: 'res', k: 0, v: 'saved' });
  a.say({ t: 'res', k: 0, v: 'post' });
  assert.equal((await b2.next('res')).v, 'post');

  // rubbish: let go of
  const d = join(await newCode());
  await d.ready;
  await d.next('duel');
  d.say('{"t":"nonsense"}');
  for (let i = 0; i < 200 && d.closed === null; i++) await sleep(10);
  assert.equal(d.closed, 1003);

  // leaving: the other's told, and it's a new match with whoever's next
  b2.say({ t: 'bye' });
  await a.next('left');
  const e = join(code);
  await e.ready;
  assert.deepEqual(await e.next('duel'), { t: 'duel', me: 1, here: [true, true], game: 0, kicks: ['', ''] });

  // four of them, each in the place they've been given
  const four = await newCode(VOLLEY);
  const seats = [];
  for (const as of [2, 0, 3]) {
    const p = join(four, token(), ORIGIN, `&n=4&as=${as}`);
    await p.ready;
    const m = await p.next('duel');
    assert.equal(m.me, as);
    assert.equal(m.here.length, 4);
    seats[as] = p;
  }
  await sleep(100);
  assert.deepEqual(seats[0].heard.filter((m) => m.t === 'duel').at(-1).here, [true, false, true, true]);
  const taken = join(four, token(), ORIGIN, '&n=4&as=2');
  await taken.ready;
  await taken.next('full');
  // a game's own numbers go to all the others, with whose they are; and only numbers do
  seats[0].say({ t: 'g', d: [1, 2.5, -3.14159265], by: 3 });
  for (const i of [2, 3]) assert.deepEqual(await seats[i].next('g'), { t: 'g', d: [1, 2.5, -3.1416], by: 0 });
  assert.equal(seats[0].heard.some((m) => m.t === 'g'), false);
  // one of them leaves: the rest are told who's still here, and play on
  for (const p of seats) if (p) p.heard.length = 0;
  seats[3].say({ t: 'bye' });
  assert.deepEqual((await seats[2].next('duel')).here, [true, false, true, false]);
  // a rematch is for whoever's left
  seats[0].say({ t: 'again' });
  seats[2].say({ t: 'again' });
  await seats[0].next('duel');
  assert.equal((await seats[0].next('duel')).game, 1);
  const odd = seats[0];
  odd.say({ t: 'g', d: ['x'] });
  for (let i = 0; i < 200 && odd.closed === null; i++) await sleep(10);
  assert.equal(odd.closed, 1003);
  seats[2].ws.close();
  taken.ws.close();

  // two at tennis, whose page has it as a match for four: whoever's left is told who's here, not just that someone's gone
  const singles = await newCode(TENNIS);
  const [near, far] = [0, 1].map((as) => join(singles, token(), ORIGIN, `&n=4&as=${as}`));
  await Promise.all([near.ready, far.ready]);
  await sleep(100);
  assert.deepEqual(near.heard.filter((m) => m.t === 'duel').at(-1).here, [true, true, false, false]);
  near.heard.length = 0;
  far.say({ t: 'bye' });
  assert.deepEqual((await near.next('duel')).here, [true, false, false, false]);
  near.ws.close();
  // (and an odd number of places is no number at all)
  const odder = join(await newCode(TENNIS), token(), ORIGIN, '&n=2.5');
  await odder.ready;
  assert.equal((await odder.next('duel')).here.length, 2);
  odder.ws.close();

  if (process.env.GRACE) {
    a.heard.length = 0;
    e.ws.close(3000);
    await a.next('away');
    await a.next('left', 40_000);
    // nobody came: it's not kept for them for ever; nor once they've all gone
    const missed = await newCode();
    a.say({ t: 'bye' });
    await sleep(32_000);
    await assert.rejects(join(missed).ready, 'too late for it');
    await assert.rejects(join(code).ready, 'over, and everyone gone');
  }
  for (const p of [a, c, e]) p.ws.close();
  await sleep(150);
  console.log('match e2e: all good');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
