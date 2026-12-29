// The parts of the scrcpy 3.3.4 protocol Genie needs: read the phone's screen as
// H.264 and send it touches, keys and text.

export const VERSION = '3.3.4';
export const SHA256 = '8588238c9a5a00aa542906b6ec7e6d5541d9ffb9b5d0f6e1bc0e365e2303079e';
export const DOWNLOAD = `https://github.com/Genymobile/scrcpy/releases/download/v${VERSION}/scrcpy-server-v${VERSION}`;

const CONFIG = 1n << 63n;
const KEYFRAME = 1n << 62n;

/** Feed it bytes from the video socket. It calls back with whole packets. */
export function videoReader({ onSize, onPacket }) {
  let rest = Buffer.alloc(0);
  let need = 1 + 12; // One connection byte, then codec, width and height.
  let head = null, started = false;
  return (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= need) {
      const part = rest.subarray(0, need);
      rest = rest.subarray(need);
      if (!started) {
        started = true;
        onSize({ width: part.readUInt32BE(5), height: part.readUInt32BE(9) });
        need = 12;
      } else if (!head) {
        const flags = part.readBigUInt64BE(0);
        head = { config: (flags & CONFIG) !== 0n, key: (flags & KEYFRAME) !== 0n };
        need = part.readUInt32BE(8);
      } else {
        onPacket({ ...head, data: Buffer.from(part) });
        head = null;
        need = 12;
      }
    }
  };
}

const point = (b, at, { x, y }, { width, height }) => {
  b.writeInt32BE(Math.round(x * width), at);
  b.writeInt32BE(Math.round(y * height), at + 4);
  b.writeUInt16BE(width, at + 8);
  b.writeUInt16BE(height, at + 10);
};

const ACTION = { down: 0, up: 1, move: 2 };
export function touch(type, p, size) {
  const b = Buffer.alloc(32);
  b[0] = 2;
  b[1] = ACTION[type];
  b.writeBigInt64BE(-2n, 2); // A single finger.
  point(b, 10, p, size);
  b.writeUInt16BE(type === 'up' ? 0 : 0xffff, 22);
  return b;
}

export function scroll(p, dx, dy, size) {
  const b = Buffer.alloc(21);
  b[0] = 3;
  point(b, 1, p, size);
  const fixed = (n) => Math.round(Math.max(-1, Math.min(1, n / 16)) * 0x7fff);
  b.writeInt16BE(fixed(dx), 13);
  b.writeInt16BE(fixed(dy), 15);
  return b;
}

export function text(value) {
  const body = Buffer.from(value, 'utf8');
  const b = Buffer.alloc(5 + body.length);
  b[0] = 1;
  b.writeUInt32BE(body.length, 1);
  body.copy(b, 5);
  return b;
}

export const KEYCODES = { Enter: 66, Backspace: 67, Delete: 112, Tab: 61, Escape: 111, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 122, End: 123, back: 4, home: 3, recent: 187 };
export function key(name) {
  const press = (action) => {
    const b = Buffer.alloc(14);
    b[1] = action;
    b.writeUInt32BE(KEYCODES[name], 2);
    return b;
  };
  return Buffer.concat([press(0), press(1)]);
}
