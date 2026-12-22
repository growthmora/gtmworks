// What `npm run docs:screenshots` makes (#3922): the picture sizes and output budgets, and the honest encoders that keep
// every still under 500 KB and the animation under 5 MB without changing what the real app shows.
import sharp from 'sharp';

export const limits = {
  // Each still is under 500 KB, and the animation under 5 MB (issue #3922).
  imageBytes: 500 * 1024,
  animationBytes: 5 * 1024 * 1024,
  animationSeconds: [10, 20],
};

/** The stills saved under docs/images/, with the view each one opens and the exact viewport it is taken at. */
export const stills = [
  { file: 'team-chat-1440.webp', view: 'team-chat', width: 1440, height: 900 },
  { file: 'plan-board-1440.webp', view: 'plan-board', width: 1440, height: 900 },
  { file: 'kanban-card-1440.webp', view: 'kanban-card', width: 1440, height: 900 },
  { file: 'agent-1440.webp', view: 'agent', width: 1440, height: 900 },
  { file: 'numbers-1440.webp', view: 'numbers', width: 1440, height: 900 },
  { file: 'team-chat-390.webp', view: 'team-chat', width: 390, height: 844 },
  { file: 'plan-board-390.webp', view: 'plan-board', width: 390, height: 844 },
];

export const animationFile = 'lead-asks-board.webp';
export const animationSize = { width: 1280, height: 800 };

/**
 * Encode a screenshot as WebP, lowering the quality until it fits `maxBytes`. It never resizes the image: a still must
 * keep the exact 1440 × 900 or 390 × 844 viewport it was taken at.
 * @param {Buffer} png
 * @param {{maxBytes?:number, startQuality?:number}} [options]
 * @returns {Promise<Buffer>}
 */
export async function encodeWebp(png, { maxBytes = limits.imageBytes, startQuality = 88 } = {}) {
  for (let quality = startQuality; quality >= 30; quality -= 6) {
    const data = await sharp(png).webp({ quality, effort: 6 }).toBuffer();
    if (data.length <= maxBytes) return data;
  }
  throw new Error(`A still could not be encoded under ${maxBytes} bytes without resizing it.`);
}

/** Combine every `step` frame delays, so dropping frames keeps the animation's length in time. */
function keepEvery(frames, delays, step) {
  const keptFrames = [];
  const keptDelays = [];
  for (let index = 0; index < frames.length; index += step) {
    keptFrames.push(frames[index]);
    let held = 0;
    for (let next = index; next < Math.min(index + step, frames.length); next++) held += delays[next];
    keptDelays.push(held);
  }
  return { frames: keptFrames, delays: keptDelays };
}

/**
 * Encode captured PNG frames as an animated WebP under `maxBytes`, keeping the duration `delays` give. It first lowers
 * quality, then drops frames and hands their delays to the frame kept, so the animation stays the same story in time.
 * @param {Buffer[]} frames
 * @param {number[]} delays milliseconds per frame
 * @param {{maxBytes?:number}} [options]
 * @returns {Promise<Buffer>}
 */
export async function encodeAnimation(frames, delays, { maxBytes = limits.animationBytes } = {}) {
  if (frames.length !== delays.length || frames.length < 2) throw new Error('An animation needs one delay for each frame.');
  let keptFrames = frames;
  let keptDelays = delays;
  for (let step = 1; step <= 4; step++) {
    if (step > 1) ({ frames: keptFrames, delays: keptDelays } = keepEvery(frames, delays, step));
    for (let quality = 74; quality >= 28; quality -= 6) {
      const data = await sharp(keptFrames, { join: { animated: true } })
        .webp({ quality, effort: 4, loop: 0, delay: keptDelays })
        .toBuffer();
      if (data.length <= maxBytes) return data;
    }
  }
  throw new Error(`The animation could not be encoded under ${maxBytes} bytes.`);
}
