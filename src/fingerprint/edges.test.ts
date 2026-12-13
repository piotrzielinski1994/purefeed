import { describe, expect, it } from 'vitest';
import type { GrayImage } from '../shared/types.ts';

const loadEdges = () => import('./edges.ts');

function image(width: number, height: number, pixel: (x: number, y: number) => number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = pixel(x, y);
  return { width, height, data };
}

function bitCount(words: Uint32Array): number {
  let n = 0;
  for (const w of words) {
    let x = w;
    while (x) {
      n += x & 1;
      x >>>= 1;
    }
  }
  return n;
}

describe('edge map (AC-027, AC-028)', () => {
  it('should set about one 64-cell line of bits if the image holds one strong straight edge', async () => {
    const { edgeMap64 } = await loadEdges();
    const vertical = bitCount(edgeMap64(image(256, 256, (x) => (x < 128 ? 0 : 255))));
    const horizontal = bitCount(edgeMap64(image(256, 256, (_x, y) => (y < 128 ? 0 : 255))));
    expect(vertical).toBeGreaterThanOrEqual(60);
    expect(vertical).toBeLessThanOrEqual(4 * 64);
    expect(horizontal).toBe(vertical);
  });

  it('should set a full line of bits at any position of a weak edge relative to the 4-pixel cell grid', async () => {
    const { edgeMap64 } = await loadEdges();
    const weakStepAt = (edge: number) => image(256, 256, (x) => (x < edge ? 100 : 160));
    const counts = [128, 129, 130, 131].map((edge) => bitCount(edgeMap64(weakStepAt(edge))));
    expect(counts.every((n) => n >= 64)).toBe(true);
  });
});
