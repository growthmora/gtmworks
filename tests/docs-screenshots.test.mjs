import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { animationFile, animationSize, limits, stills } from '../scripts/docs-screenshots-lib.mjs';

// #3922: the repository's pictures of the real app are committed under docs/images/, made again by one command from the
// demo team on a local cloud:up app, with every still under 500 KB and the 10-20 s animation under 5 MB.
const root = join(import.meta.dirname, '..');
const images = join(root, 'docs/images');

test('npm run docs:screenshots runs the one script against the local demo app, never a production target', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['docs:screenshots'], 'node scripts/docs-screenshots.mjs');
  const script = readFileSync(join(root, 'scripts/docs-screenshots.mjs'), 'utf8');
  assert.match(script, /assertLocalTarget\(origin\)/);
  assert.match(script, /seedDemo\(\)/);
  assert.match(script, /origin = 'http:\/\/127\.0\.0\.1:3000'/);
  const lib = readFileSync(join(root, 'scripts/docs-screenshots-lib.mjs'), 'utf8');
  assert.match(lib, /imageBytes: 500 \* 1024/);
  assert.match(lib, /animationBytes: 5 \* 1024 \* 1024/);
  assert.match(lib, /animationSeconds: \[10, 20\]/);
});

test('every still in docs/images/ is a 1440x900 or 390x844 picture under 500 KB', async () => {
  assert.equal(stills.length, 7);
  for (const shot of stills) {
    const file = join(images, shot.file);
    assert.ok(existsSync(file), `${shot.file} exists`);
    assert.ok(statSync(file).size <= limits.imageBytes, `${shot.file} is under 500 KB`);
    const info = await sharp(file).metadata();
    assert.ok(['webp', 'png'].includes(info.format), `${shot.file} is PNG or WebP`);
    assert.deepEqual([info.width, info.height], [shot.width, shot.height], `${shot.file} is at its exact viewport size`);
    assert.equal(info.pages ?? 1, 1, `${shot.file} is a still`);
  }
});

test('the animation in docs/images/ is 10 to 20 seconds long and under 5 MB', async () => {
  const file = join(images, animationFile);
  assert.ok(existsSync(file), `${animationFile} exists`);
  assert.ok(statSync(file).size <= limits.animationBytes, `${animationFile} is under 5 MB`);
  const info = await sharp(file, { animated: true }).metadata();
  assert.ok(['webp', 'gif'].includes(info.format), `${animationFile} is an animated WebP or GIF`);
  assert.ok((info.pages ?? 0) > 1, `${animationFile} has multiple frames`);
  assert.deepEqual([info.width, info.pageHeight], [animationSize.width, animationSize.height]);
  const seconds = (info.delay ?? []).reduce((sum, value) => sum + value, 0) / 1000;
  assert.ok(seconds >= 10 && seconds <= 20, `${animationFile} lasts ${seconds.toFixed(1)} s`);
});

test('the encoders keep a still and an animation under their budgets without changing the pictures\' size', async () => {
  const { encodeWebp, encodeAnimation } = await import('../scripts/docs-screenshots-lib.mjs');
  const red = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#b3232b' } }).png().toBuffer();
  const blue = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#1c2f6a' } }).png().toBuffer();
  const still = await encodeWebp(red, { maxBytes: 500 });
  assert.ok(still.length <= 500);
  assert.deepEqual([(await sharp(still).metadata()).width, (await sharp(still).metadata()).height], [64, 48]);
  const animation = await encodeAnimation([red, blue], [500, 500]);
  const info = await sharp(animation, { animated: true }).metadata();
  assert.equal(info.pages, 2);
  assert.equal((info.delay ?? []).reduce((sum, value) => sum + value, 0), 1000);
});
