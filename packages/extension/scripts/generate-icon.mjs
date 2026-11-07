import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Simple CRC32 implementation
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcBuf = Buffer.alloc(4);
  const typeAndData = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(typeAndData), 0);

  return Buffer.concat([lenBuf, typeAndData, crcBuf]);
}

function generateIcon(outPath) {
  const width = 128;
  const height = 128;

  // Pixels buffer: 128 x 128 RGBA
  const pixels = new Uint8Array(width * height * 4);

  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 4;
    // Alpha blending
    const srcA = a / 255;
    const dstA = pixels[idx + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA > 0) {
      pixels[idx] = Math.round((r * srcA + pixels[idx] * dstA * (1 - srcA)) / outA);
      pixels[idx + 1] = Math.round((g * srcA + pixels[idx + 1] * dstA * (1 - srcA)) / outA);
      pixels[idx + 2] = Math.round((b * srcA + pixels[idx + 2] * dstA * (1 - srcA)) / outA);
      pixels[idx + 3] = Math.round(outA * 255);
    }
  };

  const drawCircle = (cx, cy, radius, r, g, b, a = 255) => {
    const r2 = radius * radius;
    for (let y = Math.floor(cy - radius - 1); y <= Math.ceil(cy + radius + 1); y++) {
      for (let x = Math.floor(cx - radius - 1); x <= Math.ceil(cx + radius + 1); x++) {
        const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
        if (d <= radius - 0.5) {
          setPixel(x, y, r, g, b, a);
        } else if (d <= radius + 0.5) {
          const aa = Math.round(a * (radius + 0.5 - d));
          setPixel(x, y, r, g, b, aa);
        }
      }
    }
  };

  const drawLine = (x0, y0, x1, y1, r, g, b, a = 255, thickness = 2) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / len;
    const uy = dy / len;
    const steps = Math.ceil(len * 2);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + t * dx;
      const y = y0 + t * dy;
      drawCircle(x, y, thickness / 2, r, g, b, a);
    }
  };

  // 1. Draw rounded dark container background
  const cornerRadius = 24;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let inside = true;
      let distToCorner = 0;

      const corners = [
        [cornerRadius, cornerRadius],
        [width - 1 - cornerRadius, cornerRadius],
        [cornerRadius, height - 1 - cornerRadius],
        [width - 1 - cornerRadius, height - 1 - cornerRadius],
      ];

      if (x < cornerRadius && y < cornerRadius) {
        distToCorner = Math.sqrt((x - corners[0][0]) ** 2 + (y - corners[0][1]) ** 2);
        if (distToCorner > cornerRadius) inside = false;
      } else if (x > width - 1 - cornerRadius && y < cornerRadius) {
        distToCorner = Math.sqrt((x - corners[1][0]) ** 2 + (y - corners[1][1]) ** 2);
        if (distToCorner > cornerRadius) inside = false;
      } else if (x < cornerRadius && y > height - 1 - cornerRadius) {
        distToCorner = Math.sqrt((x - corners[2][0]) ** 2 + (y - corners[2][1]) ** 2);
        if (distToCorner > cornerRadius) inside = false;
      } else if (x > width - 1 - cornerRadius && y > height - 1 - cornerRadius) {
        distToCorner = Math.sqrt((x - corners[3][0]) ** 2 + (y - corners[3][1]) ** 2);
        if (distToCorner > cornerRadius) inside = false;
      }

      if (inside) {
        // Gradient from #1e1e2e (30, 30, 46) to #11111b (17, 17, 27)
        const t = (x + y) / (width + height);
        const bgR = Math.round(30 - t * 12);
        const bgG = Math.round(30 - t * 12);
        const bgB = Math.round(48 - t * 18);
        setPixel(x, y, bgR, bgG, bgB, 255);
      }
    }
  }

  // 2. Draw border stroke around card
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Border accent glow
      const inBox = x >= 4 && x < width - 4 && y >= 4 && y < height - 4;
      const isBorder = !inBox && (x >= 2 && x < width - 2 && y >= 2 && y < height - 2);
      if (isBorder) {
        setPixel(x, y, 99, 102, 241, 120); // Indigo glow
      }
    }
  }

  // Graph nodes specification:
  // Node 1 (Root / Hub): (42, 64), color: #38bdf8 (Sky blue)
  // Node 2 (Top Branch): (86, 36), color: #818cf8 (Indigo)
  // Node 3 (Mid Branch): (92, 68), color: #34d399 (Emerald)
  // Node 4 (Bottom Branch): (80, 96), color: #f472b6 (Pink)
  // Node 5 (Leaf): (104, 96), color: #fbbf24 (Amber)
  const nodes = [
    { x: 38, y: 64, r: 12, color: [56, 189, 248] },   // Sky blue
    { x: 88, y: 34, r: 9, color: [129, 140, 248] },  // Indigo
    { x: 94, y: 64, r: 9, color: [52, 211, 153] },   // Emerald
    { x: 74, y: 94, r: 8, color: [244, 114, 182] },  // Pink
    { x: 104, y: 94, r: 7, color: [251, 191, 36] },  // Amber
  ];

  // Draw edges
  const edges = [
    [0, 1],
    [0, 2],
    [0, 3],
    [3, 4],
    [2, 4],
  ];

  for (const [from, to] of edges) {
    const n1 = nodes[from];
    const n2 = nodes[to];
    // Line glow
    drawLine(n1.x, n1.y, n2.x, n2.y, 148, 163, 184, 90, 4);
    // Line core
    drawLine(n1.x, n1.y, n2.x, n2.y, 226, 232, 240, 220, 2);
  }

  // Draw nodes
  for (const node of nodes) {
    // Outer halo glow
    drawCircle(node.x, node.y, node.r + 3, node.color[0], node.color[1], node.color[2], 80);
    // Node body
    drawCircle(node.x, node.y, node.r, node.color[0], node.color[1], node.color[2], 255);
    // Inner white highlight
    drawCircle(node.x - Math.floor(node.r * 0.3), node.y - Math.floor(node.r * 0.3), Math.max(2, Math.floor(node.r * 0.35)), 255, 255, 255, 180);
  }

  // PNG encoding: scanlines with filter byte 0
  const scanlineLength = 1 + width * 4;
  const rawData = Buffer.alloc(height * scanlineLength);

  for (let y = 0; y < height; y++) {
    const offset = y * scanlineLength;
    rawData[offset] = 0; // Filter: None
    const rowOffset = y * width * 4;
    for (let x = 0; x < width * 4; x++) {
      rawData[offset + 1 + x] = pixels[rowOffset + x];
    }
  }

  const compressedData = zlib.deflateSync(rawData);

  // PNG Header
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // Bit depth: 8
  ihdrData[9] = 6; // Color type: 6 (RGBA)
  ihdrData[10] = 0; // Compression: Deflate
  ihdrData[11] = 0; // Filter: Standard
  ihdrData[12] = 0; // Interlace: None
  const ihdrChunk = createChunk('IHDR', ihdrData);

  // IDAT chunk
  const idatChunk = createChunk('IDAT', compressedData);

  // IEND chunk
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  const pngBuffer = Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
  fs.writeFileSync(outPath, pngBuffer);
  console.log(`Generated ${width}x${height} PNG icon at ${outPath} (${pngBuffer.length} bytes)`);
}

const targetPath = path.resolve(__dirname, '../icon.png');
generateIcon(targetPath);

