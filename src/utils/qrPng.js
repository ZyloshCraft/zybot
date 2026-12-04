import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Convertit une chaîne QR Baileys en Data URL PNG scannable (data:image/png;base64,...)
 */
export function qrTextToPngDataUrl(qrText, scale = 8, margin = 4) {
  if (!qrText || typeof qrText !== 'string') return null;

  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(qrText);
  qr.make();

  const modules = qr.getModuleCount();
  const size = (modules + margin * 2) * scale;
  const rowStride = 1 + size;
  const raw = Buffer.alloc(rowStride * size, 255);

  for (let y = 0; y < size; y++) {
    raw[y * rowStride] = 0; // PNG filter type 0
  }

  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      if (!qr.isDark(r, c)) continue;
      const yStart = (r + margin) * scale;
      const xStart = (c + margin) * scale;
      for (let dy = 0; dy < scale; dy++) {
        const rowOffset = (yStart + dy) * rowStride + 1 + xStart;
        raw.fill(0, rowOffset, rowOffset + scale);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);

  return `data:image/png;base64,${png.toString('base64')}`;
}
