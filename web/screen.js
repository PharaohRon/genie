// Draws the site or app. Websites arrive as pictures, phones as H.264 video.

import { $ } from './common.js';

const canvas = $('#screen');
const pen = canvas.getContext('2d', { alpha: false });
let decoder = null, config = null, codec = '', clean = false, at = 0, asked = 0, turn = 0, shown = 0;

function draw(image, width, height) {
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  pen.drawImage(image, 0, 0);
  image.close();
}

export function clearScreen() {
  if (decoder?.state !== 'closed') decoder?.close();
  decoder = null;
  config = null;
  clean = false;
  shown = ++turn;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
}

export async function showPicture(bytes, done) {
  const mine = ++turn;
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).catch(() => null);
  if (!image) return;
  // Pictures can finish out of order. Never go back to an older one.
  if (mine < shown) { image.close(); return; }
  shown = mine;
  draw(image, image.width, image.height);
  done();
}

/** The codec name comes from the first bytes of the stream's own settings. */
function codecOf(b) {
  for (let i = 0; i + 6 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1 && (b[i + 3] & 31) === 7) {
      return `avc1.${[...b.subarray(i + 4, i + 7)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '';
}

export function showVideo(type, bytes, done, askFull) {
  if (!('VideoDecoder' in window)) return;
  const ask = () => { if (Date.now() - asked > 1000) { asked = Date.now(); askFull(); } };
  if (type === 2) {
    config = bytes.slice();
    codec = codecOf(config);
    clean = false;
    return;
  }
  if (!config) { ask(); return; }
  if (!decoder || decoder.state === 'closed') {
    clean = false;
    decoder = new VideoDecoder({ output: (frame) => { draw(frame, frame.displayWidth, frame.displayHeight); done(); }, error: () => { clean = false; } });
  }
  if (type === 3) {
    if (!clean) decoder.configure({ codec, optimizeForLatency: true });
    clean = true;
    const whole = new Uint8Array(config.length + bytes.length);
    whole.set(config);
    whole.set(bytes, config.length);
    bytes = whole;
  } else if (!clean) { ask(); return; }
  decoder.decode(new EncodedVideoChunk({ type: type === 3 ? 'key' : 'delta', timestamp: at += 33_333, data: bytes }));
}
