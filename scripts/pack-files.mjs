// The build's scripts and stylesheets, packed once by the build and sent as they are (#4510). Next.js packs each of them
// again for every browser that asks, with gzip: about a fifth of the web server's work for a page opened with an empty
// cache, which every browser has after an update. Brotli at its best takes too long to run for a request and is a sixth
// smaller, so the build's last step (scripts/build.sh) runs it and leaves `<file>.br` beside the file, which the web server
// sends (packedFiles in scripts/web-requests.mjs).
//   node scripts/pack-files.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const pack = promisify(brotliCompress);
/** Packs every script and stylesheet of a build that is smaller for it. @param {string} dir the app's folder */
export async function packFiles(dir) {
  const folder = join(dir, '.next/static'); let from = 0, to = 0;
  await Promise.all(readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(name => /\.(?:js|css)$/.test(name)).map(async name => {
    const file = readFileSync(join(folder, name));
    const packed = await pack(file, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT, [constants.BROTLI_PARAM_SIZE_HINT]: file.length } });
    if (packed.length >= file.length) return;
    writeFileSync(join(folder, `${name}.br`), packed); from += file.length; to += packed.length;
  }));
  return { from, to };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { from, to } = await packFiles(join(dirname(fileURLToPath(import.meta.url)), '..'));
  console.log(`Packed the scripts and stylesheets: ${Math.round(from / 1024)} KB to ${Math.round(to / 1024)} KB.`);
}
