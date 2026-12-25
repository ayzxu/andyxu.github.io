/* people-pack — the people's file made smaller, losing nothing.

     node tools/campus/people-pack.mjs [file]            packs it, in place
     node tools/campus/people-pack.mjs --unpack [file]   prints it as people.py wrote it

   (file: public/campus/people.bin.gz unless another is given.)

   The campus's loading screen waits for this file, because your own body is
   in it. people.py writes each figure's arrays as they are, and gzipped that
   was 2.0 MB. Here the corners' positions, normals and texture coordinates are
   coded with meshoptimizer's vertex codec and the triangles with its index
   codec, and the same arrays of every figure are put side by side; gzip then
   gets the file down to about 1.35 MB. The rest is left as it is: the codec
   made the joints, their weights, the parts and the heavier morph bigger.

   Nothing is put in another order. humans.ts finds the hair as the first run
   of the two-sided triangles, and joins a seam's corners up by the first one
   at each place, so what it reads back must be the very arrays people.py
   wrote. (Reordering for the codecs would have saved another 0.2 MB.) The
   index codec does start some triangles at another corner, the same triangle
   the same way round; two bits a triangle say how far to turn each back.

   Before the file is written, everything is read back with the decoder the
   site uses and checked byte for byte against what came in. The packed file
   keeps people.py's header, with each figure's arrays under `packed` instead
   of `lods`, so a page from before it can't read them as they were: it finds
   none, and keeps its simple figures. The arrays' digests, as people.py wrote
   them, go to src/windows/campus/tests/fixtures/people.json, for a test that
   the site reads them back the same.

   --unpack is for people.py --lighter, which reads the full figures back. */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = resolve(HERE, '../../public/campus/people.bin.gz');
const DIGESTS = resolve(HERE, '../../src/windows/campus/tests/fixtures/people.json');

/** A level's arrays, in the order people.py writes them (its ARRAYS) */
const ARRAYS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'part', 'heavy', 'index'];
/** The arrays coded a corner at a time */
const BY_CORNER = new Set(['position', 'normal', 'uv']);
const WIDTH = { int8: 1, uint8: 1, int16: 2, uint16: 2 };

/** [u32 length][the header, JSON][the blob], as people.py frames it */
function open(raw) {
  const n = raw.readUInt32LE(0);
  return { header: JSON.parse(raw.subarray(4, 4 + n).toString()), blob: raw.subarray(4 + n) };
}

function frame(header, blob) {
  let json = JSON.stringify(header);
  // (so the blob starts on a multiple of four, where any of its types can be read)
  json += ' '.repeat((4 - ((4 + Buffer.byteLength(json)) % 4)) % 4);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(Buffer.byteLength(json));
  return Buffer.concat([head, Buffer.from(json), blob]);
}

/** Its bytes, gunzipped if they were gzipped */
function bytesOf(file) {
  const buf = readFileSync(file);
  return buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
}

/** A blob, put together a piece at a time, each where its type can be read */
function blobber() {
  const pieces = [];
  let at = 0;
  return {
    put(bytes, align) {
      const pad = (align - (at % align)) % align;
      if (pad) pieces.push(Buffer.alloc(pad));
      at += pad;
      pieces.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      const offset = at;
      at += bytes.byteLength;
      return offset;
    },
    done: () => Buffer.concat(pieces),
  };
}

/** A corner's numbers, padded out to a multiple of four bytes (the codec's rule) */
const strideOf = (bytes, count) => (bytes / count + 3) & ~3;

/** Turns each triangle back to start at the corner it started at: two bits
    each, how far it was turned (in place) */
function turnBack(index, turns) {
  for (let t = 0; t < index.length / 3; t++) {
    const turn = (turns[t >> 2] >> ((t & 3) * 2)) & 3;
    const i = 3 * t;
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (turn === 1) [index[i], index[i + 1], index[i + 2]] = [c, a, b];
    else if (turn === 2) [index[i], index[i + 1], index[i + 2]] = [b, c, a];
  }
}

/** One array's bytes, from a spec in either file: [offset, size, dtype] as it
    is, or [offset, size, dtype, codec, bytes] packed */
function read(blob, [offset, size, dtype, codec, bytes], count) {
  const width = WIDTH[dtype];
  if (!codec) return blob.subarray(offset, offset + size * width);
  const src = blob.subarray(offset, offset + bytes);
  const out = new Uint8Array(size * width);
  if (codec === 'triangles') {
    MeshoptDecoder.decodeIndexBuffer(out, size, width, src);
    turnBack(new Uint16Array(out.buffer), blob.subarray(offset + bytes, offset + bytes + Math.ceil(size / 12)));
    return out;
  }
  const per = (size * width) / count;
  const stride = strideOf(size * width, count);
  const padded = new Uint8Array(count * stride);
  MeshoptDecoder.decodeVertexBuffer(padded, count, stride, src);
  for (let i = 0; i < count; i++) out.set(padded.subarray(i * stride, i * stride + per), i * per);
  return out;
}

/** The corners of one array, coded */
function codeCorners(bytes, count) {
  const per = bytes.byteLength / count;
  const stride = strideOf(bytes.byteLength, count);
  const padded = new Uint8Array(count * stride);
  for (let i = 0; i < count; i++) padded.set(bytes.subarray(i * per, i * per + per), i * stride);
  // (level 3 of the codec's version 1, the smallest; any decoder from meshoptimizer 0.23 on reads it)
  return MeshoptEncoder.encodeVertexBufferLevel(padded, count, stride, 3, 1);
}

/** The triangles, coded, and how far the codec turned each */
function codeTriangles(bytes, size) {
  const index = new Uint16Array(size);
  new Uint8Array(index.buffer).set(bytes);
  const code = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(index.buffer), size, 2);
  const back = new Uint16Array(size);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(back.buffer), size, 2, code);
  const turns = new Uint8Array(Math.ceil(size / 12));
  for (let t = 0; t < size / 3; t++) {
    const i = 3 * t;
    const turn = [0, 1, 2].find((r) => [0, 1, 2].every((j) => back[i + j] === index[i + ((j + r) % 3)]));
    if (turn === undefined) throw new Error(`triangle ${t} came back as another`);
    turns[t >> 2] |= turn << ((t & 3) * 2);
  }
  return { code, turns };
}

/** people.py's file (ungzipped), packed */
export async function pack(raw) {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const { header, blob } = open(raw);
  if (header.version !== 1) throw new Error(`can only pack people.py's own file (version 1), not version ${header.version}`);
  const out = blobber();
  const packed = header.models.map((m) => m.lods.map((L) => ({ count: L.count, split: L.split })));
  // each array of every figure side by side: gzip finds more like them within its reach
  for (const k of ARRAYS) {
    header.models.forEach((m, mi) =>
      m.lods.forEach((L, li) => {
        const [, size, dtype] = L[k];
        const bytes = read(blob, L[k], L.count);
        let spec;
        if (k === 'index') {
          const { code, turns } = codeTriangles(bytes, size);
          spec = [out.put(code, 1), size, dtype, 'triangles', code.byteLength];
          out.put(turns, 1);
        } else if (BY_CORNER.has(k)) {
          const code = codeCorners(bytes, L.count);
          spec = [out.put(code, 1), size, dtype, 'corners', code.byteLength];
        } else spec = [out.put(bytes, WIDTH[dtype]), size, dtype];
        packed[mi][li][k] = spec;
      }),
    );
  }
  const { models, ...rest } = header;
  const file = frame({ ...rest, version: 2, models: models.map(({ lods: _, ...m }, mi) => ({ ...m, packed: packed[mi] })) }, out.done());

  // read back, as the site will, and every byte the same
  const again = open(file);
  header.models.forEach((m, mi) =>
    m.lods.forEach((L, li) => {
      const P = again.header.models[mi].packed[li];
      for (const k of ARRAYS) {
        if (Buffer.compare(read(blob, L[k], L.count), read(again.blob, P[k], P.count))) throw new Error(`${m.sex} ${m.name}, level ${li}: ${k} didn't come back the same`);
      }
    }),
  );
  return file;
}

/** A packed file (ungzipped), as people.py wrote it: the same arrays, at the same places */
export async function unpack(raw) {
  const { header, blob } = open(raw);
  if (header.version === 1) return raw;
  await MeshoptDecoder.ready;
  const out = blobber();
  const { models, ...rest } = header;
  const lods = models.map((m) =>
    m.packed.map((P) => {
      const L = { count: P.count, split: P.split };
      for (const k of ARRAYS) L[k] = [out.put(read(blob, P[k], P.count), 4), P[k][1], P[k][2]];
      return L;
    }),
  );
  return frame({ ...rest, version: 1, models: models.map(({ packed: _, ...m }, mi) => ({ ...m, lods: lods[mi] })) }, out.done());
}

/** Each array's SHA-256 (the first 64 bits), by figure and level */
function digests(raw) {
  const { header, blob } = open(raw);
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const rows = header.models.map((m) => {
    const lods = m.lods.map((L) => `    ${JSON.stringify(Object.fromEntries(ARRAYS.map((k) => [k, sha(read(blob, L[k], L.count))])))}`);
    return `  ${JSON.stringify(`${m.sex} ${m.name}`)}: [\n${lods.join(',\n')}\n  ]`;
  });
  return `{\n${rows.join(',\n')}\n}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const file = resolve(args.find((a) => !a.startsWith('--')) ?? FILE);
  const raw = bytesOf(file);
  if (args.includes('--unpack')) {
    process.stdout.write(await unpack(raw));
    return;
  }
  const { header } = open(raw);
  if (header.version !== 1) {
    console.log(`${file} is packed already`);
    return;
  }
  const was = readFileSync(file).length;
  const gz = gzipSync(await pack(raw), { level: 9 });
  writeFileSync(file, gz);
  // (the test's digests are of the site's own file)
  if (file === FILE) writeFileSync(DIGESTS, digests(raw));
  console.log(`packed ${file}: ${Math.round(was / 1024)} KB -> ${Math.round(gz.length / 1024)} KB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
