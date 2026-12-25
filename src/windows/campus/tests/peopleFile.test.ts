import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readPeople } from '../humans';
import digests from './fixtures/people.json';

const ARRAYS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'part', 'heavy', 'index'] as const;

/** A buffer of its own, holding just these bytes */
const own = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const sha = (a: ArrayBufferView) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16);

describe("the people's file", () => {
  it('reads back exactly the arrays people.py wrote, packed as it is (people-pack.mjs)', async () => {
    const raw = gunzipSync(readFileSync(fileURLToPath(new URL('../../../../public/campus/people.bin.gz', import.meta.url))));
    const { header, levels } = await readPeople(own(raw));
    expect(header.version).toBe(2);
    const wrote = digests as Record<string, Record<string, string>[]>;
    expect(header.models.map((m) => `${m.sex} ${m.name}`)).toEqual(Object.keys(wrote));
    header.models.forEach((m, mi) => {
      expect(levels[mi]).toHaveLength(wrote[`${m.sex} ${m.name}`].length);
      levels[mi].forEach((L, li) => {
        for (const k of ARRAYS) expect([m.name, li, k, sha(L[k])]).toEqual([m.name, li, k, wrote[`${m.sex} ${m.name}`][li][k]]);
        expect(L.position.length).toBe(L.count * 3);
        expect(Array.from(L.index).reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(L.count);
      });
    });
  });

  it('still reads one as people.py writes it', async () => {
    const arrays = {
      position: new Int16Array([1, 2, 3, -4, -5, -6, 7, 8, 9]),
      normal: new Int8Array([0, 0, 127, 0, 127, 0, 127, 0, 0]),
      uv: new Uint16Array([0, 0, 65535, 0, 0, 65535]),
      skinIndex: new Uint8Array([0, 1, 0, 0, 2, 0, 0, 0, 3, 4, 0, 0]),
      skinWeight: new Uint8Array([255, 0, 0, 0, 128, 127, 0, 0, 200, 55, 0, 0]),
      part: new Uint8Array([0, 1, 2]),
      heavy: new Int8Array([1, -1, 0, 2, -2, 0, 3, -3, 0]),
      index: new Uint16Array([0, 1, 2]),
    };
    // laid out as people.py's save() lays it: each array on a multiple of four
    const lod: Record<string, unknown> = { count: 3, split: 3 };
    const blob: number[] = [];
    for (const k of ARRAYS) {
      while (blob.length % 4) blob.push(0);
      lod[k] = [blob.length, arrays[k].length, arrays[k].constructor.name.replace('Array', '').toLowerCase()];
      blob.push(...new Uint8Array(arrays[k].buffer));
    }
    let json = JSON.stringify({ version: 1, scale: { position: 2.5, heavy: 0.12 }, atlas: { width: 4, height: 4, vScale: 1 }, models: [{ name: 'tee', sex: 'male', skeleton: {}, lods: [lod] }] });
    json += ' '.repeat((4 - (json.length % 4)) % 4);
    const file = new Uint8Array([...new Uint8Array(new Uint32Array([json.length]).buffer), ...new TextEncoder().encode(json), ...blob]);
    const { levels } = await readPeople(own(file));
    for (const k of ARRAYS) expect(Array.from(levels[0][0][k])).toEqual(Array.from(arrays[k]));
    expect(levels[0][0].split).toBe(3);
  });
});
