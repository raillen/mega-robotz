// Codificador PNG (RGBA8) headless, copiado do VehicleCraft (src/core/encoding/png.ts). Sem DOM e sem zlib.
// Deflate = LZ77 (hash chains, 32 KiB window) + fixed Huffman codes (RFC 1951 §3.2.6), with per-row PNG
// filter selection (None/Sub/Up/Paeth, minimum absolute sum). Deterministic and synchronous.
// shortcut: fixed Huffman instead of dynamic trees costs ~10–20% size; upgrade if GLB size matters more.

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i += 1) {
    crc = (CRC_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + (bytes[i] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

class BitWriter {
  private bytes: Uint8Array = new Uint8Array(1 << 16);
  private length = 0;
  private bitBuffer = 0;
  private bitCount = 0;

  writeBits(value: number, count: number): void {
    this.bitBuffer |= value << this.bitCount;
    this.bitCount += count;
    while (this.bitCount >= 8) {
      this.pushByte(this.bitBuffer & 0xff);
      this.bitBuffer >>>= 8;
      this.bitCount -= 8;
    }
  }

  /** Huffman codes are defined MSB-first; deflate packs bits LSB-first, so reverse them. */
  writeCode(code: number, count: number): void {
    let reversed = 0;
    for (let i = 0; i < count; i += 1) reversed |= ((code >>> i) & 1) << (count - 1 - i);
    this.writeBits(reversed, count);
  }

  pushByte(byte: number): void {
    if (this.length === this.bytes.length) {
      const grown = new Uint8Array(this.bytes.length * 2);
      grown.set(this.bytes);
      this.bytes = grown;
    }
    this.bytes[this.length] = byte;
    this.length += 1;
  }

  finish(): Uint8Array {
    if (this.bitCount > 0) this.pushByte(this.bitBuffer & 0xff);
    this.bitBuffer = 0;
    this.bitCount = 0;
    return this.bytes.slice(0, this.length);
  }
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

function writeLiteral(writer: BitWriter, symbol: number): void {
  if (symbol <= 143) writer.writeCode(0x30 + symbol, 8);
  else if (symbol <= 255) writer.writeCode(0x190 + symbol - 144, 9);
  else if (symbol <= 279) writer.writeCode(symbol - 256, 7);
  else writer.writeCode(0xc0 + symbol - 280, 8);
}

function findIndex(table: readonly number[], value: number): number {
  let index = table.length - 1;
  while (index > 0 && (table[index] ?? 0) > value) index -= 1;
  return index;
}

function writeMatch(writer: BitWriter, length: number, distance: number): void {
  const li = findIndex(LENGTH_BASE, length);
  writeLiteral(writer, 257 + li);
  if ((LENGTH_EXTRA[li] ?? 0) > 0) writer.writeBits(length - (LENGTH_BASE[li] ?? 0), LENGTH_EXTRA[li] ?? 0);
  const di = findIndex(DIST_BASE, distance);
  writer.writeCode(di, 5);
  if ((DIST_EXTRA[di] ?? 0) > 0) writer.writeBits(distance - (DIST_BASE[di] ?? 0), DIST_EXTRA[di] ?? 0);
}

const WINDOW = 32768;
const HASH_BITS = 15;
const MAX_CHAIN = 24;
const MAX_MATCH = 258;

export function deflateFixed(raw: Uint8Array): Uint8Array {
  const writer = new BitWriter();
  writer.writeBits(0x78, 8);
  writer.writeBits(0x01, 8);
  writer.writeBits(1, 1); // BFINAL
  writer.writeBits(1, 2); // BTYPE = fixed Huffman
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(WINDOW).fill(-1);
  const hashAt = (i: number): number =>
    ((((raw[i] ?? 0) << 10) ^ ((raw[i + 1] ?? 0) << 5) ^ (raw[i + 2] ?? 0)) * 2654435761) >>> (32 - HASH_BITS);
  const insert = (i: number): void => {
    if (i + 2 >= raw.length) return;
    const h = hashAt(i);
    prev[i % WINDOW] = head[h] ?? -1;
    head[h] = i;
  };
  let i = 0;
  while (i < raw.length) {
    let bestLength = 0;
    let bestDistance = 0;
    if (i + 2 < raw.length) {
      let candidate = head[hashAt(i)] ?? -1;
      let chain = 0;
      while (candidate >= 0 && i - candidate <= WINDOW && chain < MAX_CHAIN) {
        let length = 0;
        const limit = Math.min(MAX_MATCH, raw.length - i);
        while (length < limit && raw[candidate + length] === raw[i + length]) length += 1;
        if (length > bestLength) {
          bestLength = length;
          bestDistance = i - candidate;
          if (length === limit) break;
        }
        candidate = prev[candidate % WINDOW] ?? -1;
        chain += 1;
      }
    }
    if (bestLength >= 3) {
      writeMatch(writer, bestLength, bestDistance);
      for (let k = 0; k < bestLength; k += 1) insert(i + k);
      i += bestLength;
    } else {
      writeLiteral(writer, raw[i] ?? 0);
      insert(i);
      i += 1;
    }
  }
  writeLiteral(writer, 256);
  const checksum = adler32(raw);
  const body = writer.finish();
  const out = new Uint8Array(body.length + 4);
  out.set(body);
  out[body.length] = (checksum >>> 24) & 0xff;
  out[body.length + 1] = (checksum >>> 16) & 0xff;
  out[body.length + 2] = (checksum >>> 8) & 0xff;
  out[body.length + 3] = checksum & 0xff;
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** PNG scanlines with the cheapest filter per row (None, Sub, Up or Paeth). */
function filterRows(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array((stride + 1) * height);
  const candidate = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    let bestType = 0;
    let bestScore = Infinity;
    let bestRow: Uint8Array = new Uint8Array(stride);
    for (const type of [0, 1, 2, 4]) {
      let score = 0;
      for (let x = 0; x < stride; x += 1) {
        const value = rgba[row + x] ?? 0;
        const left = x >= 4 ? (rgba[row + x - 4] ?? 0) : 0;
        const up = y > 0 ? (rgba[row - stride + x] ?? 0) : 0;
        const upLeft = y > 0 && x >= 4 ? (rgba[row - stride + x - 4] ?? 0) : 0;
        const predicted = type === 0 ? 0 : type === 1 ? left : type === 2 ? up : paeth(left, up, upLeft);
        const filtered = (value - predicted) & 0xff;
        candidate[x] = filtered;
        score += filtered < 128 ? filtered : 256 - filtered;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = type;
        bestRow = candidate.slice();
      }
    }
    out[y * (stride + 1)] = bestType;
    out.set(bestRow, y * (stride + 1) + 1);
  }
  return out;
}

function writeChunk(target: number[], type: string, data: Uint8Array): void {
  const chunk = new Uint8Array(8 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  for (let i = 0; i < chunk.length; i += 1) target.push(chunk[i] ?? 0);
}

export function encodePngRgba(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  if (rgba.length !== width * height * 4) {
    throw new RangeError('RGBA buffer size does not match width × height × 4.');
  }
  const header = new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 8; // bit depth
  header[9] = 6; // color type RGBA
  const bytes: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  writeChunk(bytes, 'IHDR', header);
  writeChunk(bytes, 'IDAT', deflateFixed(filterRows(width, height, rgba)));
  writeChunk(bytes, 'IEND', new Uint8Array(0));
  return Uint8Array.from(bytes);
}
