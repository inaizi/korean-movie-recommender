// __tests__/assets.test.ts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

test('bundled illustration extensions match actual encoded format accepted by Android AAPT', () => {
  const root = join(__dirname, '../assets');
  const images = [root, join(root, 'images')].flatMap(directory =>
    readdirSync(directory).filter(name => /\.(png|jpg)$/.test(name)).map(name => join(directory, name)));
  assert.ok(images.length >= 9);
  for (const path of images) {
    const bytes = readFileSync(path);
    const expected = path.endsWith('.png') ? '89504e470d0a1a0a' : 'ffd8ff';
    assert.equal(bytes.subarray(0, expected.length / 2).toString('hex'), expected, path);
  }
  for (const weight of ['Regular', 'SemiBold', 'Bold']) {
    const bytes = readFileSync(join(root, 'fonts', `Pretendard-${weight}.otf`));
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'OTTO');
  }
});
