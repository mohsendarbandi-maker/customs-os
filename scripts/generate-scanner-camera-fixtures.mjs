import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'test-results', 'scanner-fixtures');
const width = 640;
const height = 480;
const scenarios = {
  flat: { polygon: [[112, 52], [548, 52], [548, 438], [112, 438]], bg: 78, paper: 236, border: 16 },
  tilted: { polygon: [[162, 34], [572, 104], [486, 448], [76, 378]], bg: 82, paper: 235, border: 14 },
  partial: { polygon: [[-14, 78], [544, 78], [544, 442], [-14, 442]], bg: 74, paper: 232, border: 14 },
  lowlight: { polygon: [[108, 48], [548, 48], [548, 438], [108, 438]], bg: 18, paper: 76, border: 3 },
};

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = ((yi > y) !== (yj > y))
      && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-8) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointSegmentDistance(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / length)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

async function makeScenario(name, config) {
  const y = new Uint8Array(width * height);
  y.fill(config.bg);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      if (!pointInPolygon(px, py, config.polygon)) continue;
      const edge = config.polygon.some((point, index) =>
        pointSegmentDistance(px, py, point, config.polygon[(index + 1) % config.polygon.length]) < 3.5,
      );
      let value = edge ? config.border : config.paper;
      const stripe = ((px + py * 3) % 97) < 3 && py > 110 && py < height - 45;
      if (stripe) value = config.border + 18;
      const line1 = py > 150 && py < 154 && px > 175 && px < 450;
      const line2 = py > 205 && py < 209 && px > 175 && px < 482;
      const line3 = py > 260 && py < 264 && px > 175 && px < 410;
      if (line1 || line2 || line3) value = config.border + 12;
      y[py * width + px] = value;
    }
  }
  const chromaSize = (width / 2) * (height / 2);
  const u = new Uint8Array(chromaSize); u.fill(128);
  const v = new Uint8Array(chromaSize); v.fill(128);
  const header = Buffer.from('YUV4MPEG2 W640 H480 F30:1 Ip A1:1 C420jpeg\n');
  const frameHeader = Buffer.from('FRAME\n');
  const frame = Buffer.concat([frameHeader, Buffer.from(y), Buffer.from(u), Buffer.from(v)]);
  const chunks = [header];
  for (let i = 0; i < 36; i++) chunks.push(frame);
  await writeFile(path.join(output, name + '.y4m'), Buffer.concat(chunks));
}

await mkdir(output, { recursive: true });
for (const [name, config] of Object.entries(scenarios)) await makeScenario(name, config);
process.stdout.write('Generated flat, tilted, partially clipped and low-light Y4M camera fixtures.\n');
