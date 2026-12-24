// End-to-end check of the room, against `wrangler dev` running locally:
//   npx wrangler dev --port 8787 --var ALLOWED_ORIGINS:http://localhost:5173
//   node test/e2e.mjs            (or BASE=ws://localhost:8787 node test/e2e.mjs)
//   IDLE=1 node test/e2e.mjs     also checks that a quiet visitor is let go (about a minute)
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'ws://localhost:8787';
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:5173';
const ROOM_SIZE = 24;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// each visitor from an address of its own (the room lets in only so many per address)
let visitors = 0;
const nextIp = () => `10.0.${(++visitors >> 8) & 255}.${visitors & 255}`;

const VERSION = 2;
function join(room = 0, origin = ORIGIN, ip = nextIp(), v = `?v=${VERSION}`) {
  const ws = new WebSocket(`${BASE}/room/${room}${v}`, { headers: { Origin: origin, 'CF-Connecting-IP': ip } });
  const heard = [];
  const c = { ws, heard, closed: null };
  ws.onmessage = (e) => heard.push(JSON.parse(e.data));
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
      await sleep(10);
    }
    throw new Error(`no "${t}" within ${ms} ms; heard ${JSON.stringify(heard)}`);
  };
  return c;
}
// (a pose: the room passes it on without opening it, so any letters of the right sort and length will do)
const pose = (x) => `${'A'.repeat(100)}${String(x).padStart(4, '0')}`;
const WEAR = [2, 0xc8977a, 0x1c1613, 0xa01b2e, 0x2e4164, 3, 1];

async function main() {
  // the health page
  const h = await fetch(BASE.replace(/^ws/, 'http') + '/');
  assert.equal(h.status, 200);

  // a page that isn't allowed is turned away
  const stranger = join(0, 'https://evil.example');
  await assert.rejects(stranger.ready);

  // only the plain room numbers: /room/00 is not another room
  for (const room of ['00', '01', '4', 'x']) await assert.rejects(join(room).ready, `/room/${room}`);
  assert.equal((await fetch(BASE.replace(/^ws/, 'http') + '/room/00')).status, 404);

  // two visitors see each other, and each other's moves
  const a = join(1);
  await a.ready;
  const hiA = await a.next('hi');
  assert.equal(hiA.peers.length, 0);
  a.ws.send(JSON.stringify({ a: 0 }));
  await sleep(100);
  const b = join(1);
  await b.ready;
  const hiB = await b.next('hi');
  // (told of when they've said something, and not before)
  await sleep(150);
  assert.equal(a.heard.filter((m) => m.t === 'join').length, 0);
  b.ws.send(JSON.stringify({ a: 0 }));
  assert.deepEqual(hiB.peers.map((p) => p[0]), [hiA.id]);
  assert.notEqual(hiA.id, hiB.id);
  assert.notEqual(hiA.look, hiB.look, 'different looks while there are spare');
  const joined = await a.next('join');
  assert.equal(joined.id, hiB.id);

  a.ws.send(JSON.stringify({ p: pose(10) }));
  const moved = await b.next('p');
  assert.equal(moved.id, hiA.id);
  assert.equal(moved.p, pose(10));
  // and what they've got on
  a.ws.send(JSON.stringify({ w: WEAR }));
  assert.deepEqual((await b.next('w')).w, WEAR);
  // nothing comes back to the sender
  await sleep(200);
  assert.equal(a.heard.filter((m) => m.t === 'p').length, 0);

  // rubbish isn't passed on, and its sender is let go (only what the page would send)
  for (const [junk, code] of [['{', 1003], ['null', 1003], ['{"p":"short"}', 1003], [JSON.stringify({ p: `${pose(1)}!` }), 1003], [JSON.stringify({ w: [1, 2] }), 1003], [JSON.stringify({ p: 'A'.repeat(300) }), 1003], ['x'.repeat(5000), 1009], [new Uint8Array(8), 1003], ['ping', 1003]]) {
    const j = join(1);
    await j.ready;
    const hiJ = await j.next('hi');
    j.ws.send(JSON.stringify({ p: pose(0) }));
    j.ws.send(junk);
    const left = await a.next('bye');
    assert.equal(left.id, hiJ.id);
    for (let i = 0; i < 100 && j.closed === null; i++) await sleep(10);
    assert.equal(j.closed, code, `closed for ${String(junk).slice(0, 20)}`);
    await b.next('join');
    await b.next('bye');
  }
  await sleep(200);
  assert.equal(b.heard.filter((m) => m.t === 'p' && m.p !== pose(0)).length, 0);
  a.heard.length = 0;
  b.heard.length = 0;

  // a page that's been open since before the site changed: one that says so
  // is told, and one from before they did is let be, and nobody hears of either
  const past = join(1, ORIGIN, nextIp(), '?v=1');
  await past.ready;
  await past.next('old');
  const ahead = join(1, ORIGIN, nextIp(), '?v=99');
  await ahead.ready;
  await ahead.next('full');
  const ancient = join(1, ORIGIN, nextIp(), '');
  await ancient.ready;
  await ancient.next('hi');
  ancient.ws.send(JSON.stringify({ s: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }));
  assert.deepEqual((await ancient.next('hi')).peers, []);
  a.ws.send(JSON.stringify({ p: pose(5) }));
  assert.equal((await b.next('p')).p, pose(5));
  await sleep(200);
  assert.deepEqual([...a.heard, ...b.heard, ...ancient.heard], []);
  assert.equal(ancient.closed, null);
  ancient.ws.close();
  await sleep(100);
  assert.deepEqual([...a.heard, ...b.heard], []);
  a.ws.send(JSON.stringify({ p: pose(10) }));
  await b.next('p');

  // nobody looking at the page: still there, and everyone's told
  a.ws.send(JSON.stringify({ a: 1 }));
  assert.deepEqual(await b.next('a'), { t: 'a', id: hiA.id, a: 1 });
  a.ws.send(JSON.stringify({ a: 1 }));
  await sleep(150);
  assert.equal(b.heard.length, 0, 'told the once');
  a.heard.length = 0;
  b.heard.length = 0;

  // a newcomer is told where everyone is
  const c = join(1);
  await c.ready;
  const hiC = await c.next('hi');
  const seenA = hiC.peers.find((p) => p[0] === hiA.id);
  assert.equal(seenA[2], pose(10));
  assert.deepEqual(seenA[3], WEAR);
  assert.equal(seenA[4], 1);

  // leaving tells the others
  c.ws.send(JSON.stringify({ p: pose(3) }));
  c.ws.close();
  const gone = await a.next('bye');
  assert.equal(gone.id, hiC.id);

  // too many messages: the extra are dropped, then the visitor is let go
  const loud = join(2);
  await loud.ready;
  await loud.next('hi');
  const ear = join(2);
  await ear.ready;
  await ear.next('hi');
  for (let i = 0; i < 100; i++) loud.ws.send(JSON.stringify({ p: pose(i) }));
  await sleep(500);
  const passed = ear.heard.filter((m) => m.t === 'p').length;
  assert.ok(passed <= 64, `at most two seconds' worth passed on (${passed})`);
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 40; i++) loud.ws.send(JSON.stringify({ p: pose(i) }));
    await sleep(1050);
  }
  assert.equal(loud.closed, 4002, 'let go for sending too much');

  // a full room says so
  const crowd = [];
  for (let i = 0; i < ROOM_SIZE; i++) {
    const v = join(3);
    await v.ready;
    await v.next('hi');
    crowd.push(v);
  }
  const late = join(3);
  await late.ready;
  await late.next('full');
  late.ws.close();

  // no more than eight from one address in a room; the ninth is sent on
  const home = [];
  for (let i = 0; i < 8; i++) {
    const v = join(0, ORIGIN, '192.0.2.1');
    await v.ready;
    await v.next('hi');
    home.push(v);
  }
  const ninth = join(0, ORIGIN, '192.0.2.1');
  await ninth.ready;
  await ninth.next('full');
  ninth.ws.close();
  const neighbour = join(0, ORIGIN, '192.0.2.2');
  await neighbour.ready;
  await neighbour.next('hi');
  crowd.push(...home, neighbour);

  // with IPv6 a house has as many addresses as it likes: they count as the one
  for (let i = 0; i < 8; i++) {
    const v = join(0, ORIGIN, `2001:db8:12:34${i.toString(16).padStart(2, '0')}:${i}::${i + 1}`);
    await v.ready;
    await v.next('hi');
    crowd.push(v);
  }
  const roamer = join(0, ORIGIN, '2001:db8:12:34ff:dead:beef:0:9');
  await roamer.ready;
  await roamer.next('full');
  const across = join(0, ORIGIN, '2001:db8:12:3500::1');
  await across.ready;
  await across.next('hi');
  crowd.push(across);

  // a page from before the site changed counts, too: so many from one address, and so many in all
  const old = async (ip) => {
    const v = join(2, ORIGIN, ip, '');
    await v.ready;
    if (!(await Promise.race([v.next('hi').then(() => true, () => false), v.next('full').then(() => false, () => true)]))) return null;
    v.ws.send(JSON.stringify({ s: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }));
    for (let i = 0; i < 300; i++, await sleep(10)) {
      if (v.heard.some((m) => m.t === 'full')) return null;
      if (v.heard.some((m) => m.t === 'hi')) break;
    }
    crowd.push(v);
    return v;
  };
  let letIn = 0;
  for (let i = 0; i < 10; i++) if (await old('192.0.2.77')) letIn++;
  assert.equal(letIn, 8, 'eight from one address, whatever they say');
  for (let i = 0; i < ROOM_SIZE; i++) if (await old(nextIp())) letIn++;
  assert.equal(letIn, ROOM_SIZE, 'a roomful of them, and no more');
  // (and they've taken nobody's place)
  const today = join(2);
  await today.ready;
  await today.next('hi');
  crowd.push(today);

  // gone quiet: let go after IDLE_SECONDS (30), within another 30 (slow, so only with IDLE=1)
  if (process.env.IDLE) {
    const quiet = join(2);
    await quiet.ready;
    const hiQuiet = await quiet.next('hi');
    const chatty = join(2);
    await chatty.ready;
    await chatty.next('hi');
    quiet.ws.send(JSON.stringify({ a: 0 }));
    // (and one whose page isn't being looked at isn't, yet)
    const elsewhere = join(2);
    await elsewhere.ready;
    const hiElsewhere = await elsewhere.next('hi');
    elsewhere.ws.send(JSON.stringify({ a: 1 }));
    crowd.push(elsewhere);
    const tick = setInterval(() => chatty.ws.send(JSON.stringify({ p: pose(1) })), 1000);
    const told = () => chatty.heard.some((m) => m.t === 'bye' && m.id === hiQuiet.id);
    for (let i = 0; i < 140 && !told(); i++) await sleep(500);
    clearInterval(tick);
    assert.ok(told(), 'the others are told the quiet one has gone');
    assert.ok(quiet.ws.readyState >= 2, 'the quiet one is being closed');
    // (wrangler dev may not finish the close handshake; Cloudflare does)
    if (quiet.closed !== null) assert.equal(quiet.closed, 4003, 'let go for going quiet');
    assert.equal(chatty.closed, null, 'one who keeps talking stays');
    assert.ok(!chatty.heard.some((m) => m.t === 'bye' && m.id === hiElsewhere.id), 'and one who said they were away');
    crowd.push(chatty);
  }

  for (const v of [a, b, ear, ...crowd]) v.ws.close();
  await sleep(200);
  console.log('room e2e: all good');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
