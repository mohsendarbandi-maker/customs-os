export type ScanPoint = { x: number; y: number };
export type ScanCorners = [ScanPoint, ScanPoint, ScanPoint, ScanPoint];
export type ScanFilter = 'original' | 'color' | 'document' | 'grayscale' | 'bw';
export type ScanDetection = { corners: ScanCorners; confidence: number };

export const DEFAULT_SCAN_CORNERS: ScanCorners = [
  { x: 0.07, y: 0.07 },
  { x: 0.93, y: 0.07 },
  { x: 0.93, y: 0.93 },
  { x: 0.07, y: 0.93 },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distance = (a: ScanPoint, b: ScanPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const angleDistance = (a: number, b: number) => {
  const difference = Math.abs(a - b) % 180;
  return Math.min(difference, 180 - difference);
};

type HoughLine = { theta: number; rho: number; votes: number };
type OppositeLinePair = { first: HoughLine; second: HoughLine; angle: number; score: number };

function orderCorners(points: ScanPoint[]): ScanCorners {
  const center = points.reduce(
    (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
    { x: 0, y: 0 },
  );
  const ordered = [...points].sort((a, b) =>
    Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x),
  );
  let topLeftIndex = 0;
  let smallest = Number.POSITIVE_INFINITY;
  ordered.forEach((point, index) => {
    const score = point.x + point.y;
    if (score < smallest) {
      smallest = score;
      topLeftIndex = index;
    }
  });
  const rotated = [...ordered.slice(topLeftIndex), ...ordered.slice(0, topLeftIndex)];
  const cross = (rotated[1].x - rotated[0].x) * (rotated[2].y - rotated[1].y)
    - (rotated[1].y - rotated[0].y) * (rotated[2].x - rotated[1].x);
  if (cross < 0) rotated.splice(1, 3, rotated[3], rotated[2], rotated[1]);
  return rotated as unknown as ScanCorners;
}

function polygonArea(points: ScanPoint[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const next = points[(index + 1) % points.length];
    area += points[index].x * next.y - next.x * points[index].y;
  }
  return Math.abs(area) / 2;
}

function intersectLines(first: HoughLine, second: HoughLine): ScanPoint | null {
  const firstRadians = first.theta * Math.PI / 180;
  const secondRadians = second.theta * Math.PI / 180;
  const a1 = Math.cos(firstRadians);
  const b1 = Math.sin(firstRadians);
  const a2 = Math.cos(secondRadians);
  const b2 = Math.sin(secondRadians);
  const determinant = a1 * b2 - a2 * b1;
  if (Math.abs(determinant) < 0.12) return null;
  return {
    x: (first.rho * b2 - second.rho * b1) / determinant,
    y: (a1 * second.rho - a2 * first.rho) / determinant,
  };
}

function extractHoughLines(imageData: ImageData): { lines: HoughLine[]; maxVotes: number } {
  const width = imageData.width;
  const height = imageData.height;
  const pixels = imageData.data;
  if (width < 32 || height < 32) return { lines: [], maxVotes: 0 };

  const gray = new Uint8Array(width * height);
  for (let index = 0, pixel = 0; index < gray.length; index += 1, pixel += 4) {
    gray[index] = Math.round(
      pixels[pixel] * 0.299 + pixels[pixel + 1] * 0.587 + pixels[pixel + 2] * 0.114,
    );
  }

  const edgePoints: Array<{ x: number; y: number; angle: number; rhoSign: number }> = [];
  const edgeThreshold = 92;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const gx = -gray[index - width - 1] - 2 * gray[index - 1] - gray[index + width - 1]
        + gray[index - width + 1] + 2 * gray[index + 1] + gray[index + width + 1];
      const gy = -gray[index - width - 1] - 2 * gray[index - width] - gray[index - width + 1]
        + gray[index + width - 1] + 2 * gray[index + width] + gray[index + width + 1];
      if (Math.abs(gx) + Math.abs(gy) < edgeThreshold) continue;
      // Hough line normals are unoriented: opposite gradient directions map
      // to the same angle in [0, 180), with rho's sign flipped accordingly.
      let angle = Math.round(Math.atan2(gy, gx) * 180 / Math.PI);
      let rhoSign = 1;
      if (angle < 0) {
        angle += 180;
        rhoSign = -1;
      }
      if (angle >= 180) {
        angle -= 180;
        rhoSign = -1;
      }
      edgePoints.push({ x, y, angle, rhoSign });
    }
  }

  if (edgePoints.length < Math.min(width, height) * 0.35) return { lines: [], maxVotes: 0 };

  const diagonal = Math.ceil(Math.hypot(width, height));
  const rhoCount = diagonal * 2 + 1;
  const accumulator = new Uint16Array(180 * rhoCount);
  const cosines = new Float32Array(180);
  const sines = new Float32Array(180);
  for (let theta = 0; theta < 180; theta += 1) {
    const radians = theta * Math.PI / 180;
    cosines[theta] = Math.cos(radians);
    sines[theta] = Math.sin(radians);
  }

  for (const point of edgePoints) {
    for (let offset = -10; offset <= 10; offset += 1) {
      let theta = point.angle + offset;
      let rhoSign = point.rhoSign;
      if (theta < 0) {
        theta += 180;
        rhoSign *= -1;
      } else if (theta >= 180) {
        theta -= 180;
        rhoSign *= -1;
      }
      const rho = Math.round((point.x * cosines[theta] + point.y * sines[theta]) * rhoSign) + diagonal;
      if (rho >= 0 && rho < rhoCount) {
        const index = theta * rhoCount + rho;
        if (accumulator[index] < 65535) accumulator[index] += 1;
      }
    }
  }

  let maxVotes = 0;
  for (let index = 0; index < accumulator.length; index += 1) {
    if (accumulator[index] > maxVotes) maxVotes = accumulator[index];
  }
  const threshold = Math.max(14, Math.round(maxVotes * 0.19));
  const rawPeaks: HoughLine[] = [];
  for (let theta = 0; theta < 180; theta += 1) {
    for (let rhoIndex = 3; rhoIndex < rhoCount - 3; rhoIndex += 1) {
      const votes = accumulator[theta * rhoCount + rhoIndex];
      if (votes < threshold) continue;
      let isPeak = true;
      for (let angleOffset = -3; angleOffset <= 3 && isPeak; angleOffset += 1) {
        const neighbourTheta = (theta + angleOffset + 180) % 180;
        for (let rhoOffset = -5; rhoOffset <= 5; rhoOffset += 1) {
          if (angleOffset === 0 && rhoOffset === 0) continue;
          const neighbourRho = rhoIndex + rhoOffset;
          if (neighbourRho < 0 || neighbourRho >= rhoCount) continue;
          if (accumulator[neighbourTheta * rhoCount + neighbourRho] > votes) {
            isPeak = false;
            break;
          }
        }
      }
      if (isPeak) rawPeaks.push({ theta, rho: rhoIndex - diagonal, votes });
    }
  }

  rawPeaks.sort((a, b) => b.votes - a.votes);
  const lines: HoughLine[] = [];
  for (const candidate of rawPeaks) {
    if (lines.some((line) => angleDistance(line.theta, candidate.theta) < 5
      && Math.abs(line.rho - candidate.rho) < 10)) continue;
    lines.push(candidate);
    if (lines.length >= 32) break;
  }
  return { lines, maxVotes };
}

/** Finds a large, four-sided document boundary in a downscaled video frame. */
export function detectDocumentCorners(imageData: ImageData): ScanDetection | null {
  const width = imageData.width;
  const height = imageData.height;
  const { lines, maxVotes } = extractHoughLines(imageData);
  if (lines.length < 4 || maxVotes < 18) return null;

  const centerX = width / 2;
  const centerY = height / 2;
  const minimumSide = Math.min(width, height) * 0.22;
  const pairs: OppositeLinePair[] = [];

  for (let firstIndex = 0; firstIndex < lines.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < lines.length; secondIndex += 1) {
      const first = lines[firstIndex];
      const second = lines[secondIndex];
      if (angleDistance(first.theta, second.theta) > 27) continue;
      const firstRadians = first.theta * Math.PI / 180;
      const secondRadians = second.theta * Math.PI / 180;
      const firstSide = first.rho - centerX * Math.cos(firstRadians) - centerY * Math.sin(firstRadians);
      const secondSide = second.rho - centerX * Math.cos(secondRadians) - centerY * Math.sin(secondRadians);
      if (firstSide * secondSide >= 0) continue;
      const separation = Math.abs(firstSide - secondSide);
      if (separation < minimumSide || separation > Math.hypot(width, height) * 0.92) continue;
      const firstAngle = first.theta * 2 * Math.PI / 180;
      const secondAngle = second.theta * 2 * Math.PI / 180;
      const angle = (Math.atan2(Math.sin(firstAngle) + Math.sin(secondAngle), Math.cos(firstAngle) + Math.cos(secondAngle)) * 90 / Math.PI + 180) % 180;
      pairs.push({
        first,
        second,
        angle,
        score: first.votes + second.votes + separation * 0.08,
      });
    }
  }

  let best: ScanDetection | null = null;
  let bestScore = 0;
  for (let firstIndex = 0; firstIndex < pairs.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < pairs.length; secondIndex += 1) {
      const firstPair = pairs[firstIndex];
      const secondPair = pairs[secondIndex];
      const familyAngle = angleDistance(firstPair.angle, secondPair.angle);
      if (familyAngle < 57 || familyAngle > 123) continue;

      const rawIntersections = [
        intersectLines(firstPair.first, secondPair.first),
        intersectLines(firstPair.first, secondPair.second),
        intersectLines(firstPair.second, secondPair.second),
        intersectLines(firstPair.second, secondPair.first),
      ];
      if (rawIntersections.some((point) => point === null)) continue;
      const points = orderCorners(rawIntersections as ScanPoint[]);
      if (points.some((point) => point.x < -width * 0.07 || point.x > width * 1.07
        || point.y < -height * 0.07 || point.y > height * 1.07)) continue;

      const area = polygonArea(points);
      const areaRatio = area / (width * height);
      if (areaRatio < 0.18 || areaRatio > 0.985) continue;
      const sideLengths = points.map((point, index) =>
        distance(point, points[(index + 1) % points.length]),
      );
      if (sideLengths.some((length) => length < minimumSide)) continue;

      const bounded = points.map((point) => ({
        x: clamp(point.x / width, 0, 1),
        y: clamp(point.y / height, 0, 1),
      })) as unknown as ScanCorners;
      const score = (firstPair.score + secondPair.score) * Math.pow(areaRatio, 0.72);
      if (score > bestScore) {
        bestScore = score;
        best = {
          corners: bounded,
          confidence: clamp(
            ((firstPair.first.votes + firstPair.second.votes + secondPair.first.votes + secondPair.second.votes)
              / (4 * maxVotes)) * Math.sqrt(areaRatio),
            0,
            1,
          ),
        };
      }
    }
  }

  return best && best.confidence >= 0.16 ? best : null;
}

function solveLinearSystem(matrix: number[][], values: number[]): number[] {
  const size = values.length;
  const rows = matrix.map((row, index) => [...row, values[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    if (Math.abs(rows[pivot][column]) < 1e-10) throw new Error('گوشه‌های انتخاب‌شده برای اصلاح پرسپکتیو معتبر نیستند.');
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    for (let index = column; index <= size; index += 1) rows[column][index] /= divisor;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = rows[row][column];
      for (let index = column; index <= size; index += 1) rows[row][index] -= factor * rows[column][index];
    }
  }
  return rows.map((row) => row[size]);
}

export function getPerspectiveTransform(corners: ScanCorners): number[] {
  const destination: ScanPoint[] = [
    { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
  ];
  const matrix: number[][] = [];
  const values: number[] = [];
  corners.forEach((source, index) => {
    const target = destination[index];
    matrix.push([
      target.x, target.y, 1, 0, 0, 0,
      -source.x * target.x, -source.x * target.y,
    ]);
    values.push(source.x);
    matrix.push([
      0, 0, 0, target.x, target.y, 1,
      -source.y * target.x, -source.y * target.y,
    ]);
    values.push(source.y);
  });
  return solveLinearSystem(matrix, values);
}

export function warpDocumentCanvas(
  source: HTMLCanvasElement,
  corners: ScanCorners,
  maximumDimension = 2200,
): HTMLCanvasElement {
  const sourceContext = source.getContext('2d', { willReadFrequently: true });
  if (!sourceContext || source.width < 2 || source.height < 2) throw new Error('تصویر دوربین قابل پردازش نیست.');
  const sourcePixels = sourceContext.getImageData(0, 0, source.width, source.height);
  const sourceData = sourcePixels.data;
  const pixelCorners = corners.map((point) => ({
    x: clamp(point.x, 0, 1) * (source.width - 1),
    y: clamp(point.y, 0, 1) * (source.height - 1),
  })) as unknown as ScanCorners;
  const outputWidth = Math.max(
    distance(pixelCorners[0], pixelCorners[1]),
    distance(pixelCorners[3], pixelCorners[2]),
  );
  const outputHeight = Math.max(
    distance(pixelCorners[0], pixelCorners[3]),
    distance(pixelCorners[1], pixelCorners[2]),
  );
  if (outputWidth < 40 || outputHeight < 40) throw new Error('محدوده برش خیلی کوچک است؛ چهار گوشه را دوباره تنظیم کنید.');
  const scale = Math.min(1, maximumDimension / Math.max(outputWidth, outputHeight));
  const width = Math.max(2, Math.round(outputWidth * scale));
  const height = Math.max(2, Math.round(outputHeight * scale));
  const transform = getPerspectiveTransform(pixelCorners.map((point) => ({
    x: point.x / (source.width - 1),
    y: point.y / (source.height - 1),
  })) as unknown as ScanCorners);
  const [h0, h1, h2, h3, h4, h5, h6, h7] = transform;
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  const outputContext = result.getContext('2d');
  if (!outputContext) throw new Error('خروجی برش سند ساخته نشد.');
  const outputPixels = outputContext.createImageData(width, height);
  const output = outputPixels.data;

  for (let y = 0; y < height; y += 1) {
    const v = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x += 1) {
      const u = width > 1 ? x / (width - 1) : 0;
      const denominator = h6 * u + h7 * v + 1;
      if (Math.abs(denominator) < 1e-8) continue;
      const sourceX = ((h0 * u + h1 * v + h2) / denominator) * (source.width - 1);
      const sourceY = ((h3 * u + h4 * v + h5) / denominator) * (source.height - 1);
      if (sourceX < 0 || sourceY < 0 || sourceX > source.width - 1 || sourceY > source.height - 1) continue;
      const x0 = Math.floor(sourceX);
      const y0 = Math.floor(sourceY);
      const x1 = Math.min(source.width - 1, x0 + 1);
      const y1 = Math.min(source.height - 1, y0 + 1);
      const xWeight = sourceX - x0;
      const yWeight = sourceY - y0;
      const outputIndex = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const topLeft = sourceData[(y0 * source.width + x0) * 4 + channel];
        const topRight = sourceData[(y0 * source.width + x1) * 4 + channel];
        const bottomLeft = sourceData[(y1 * source.width + x0) * 4 + channel];
        const bottomRight = sourceData[(y1 * source.width + x1) * 4 + channel];
        const top = topLeft + (topRight - topLeft) * xWeight;
        const bottom = bottomLeft + (bottomRight - bottomLeft) * xWeight;
        output[outputIndex + channel] = Math.round(top + (bottom - top) * yWeight);
      }
    }
  }
  outputContext.putImageData(outputPixels, 0, 0);
  return result;
}

export function otsuThreshold(histogram: Uint32Array, total: number): number {
  let sum = 0;
  for (let index = 0; index < histogram.length; index += 1) sum += index * histogram[index];
  let backgroundWeight = 0;
  let backgroundSum = 0;
  let bestVariance = -1;
  let threshold = 168;
  for (let value = 0; value < histogram.length; value += 1) {
    backgroundWeight += histogram[value];
    if (backgroundWeight === 0) continue;
    const foregroundWeight = total - backgroundWeight;
    if (foregroundWeight === 0) break;
    backgroundSum += value * histogram[value];
    const backgroundMean = backgroundSum / backgroundWeight;
    const foregroundMean = (sum - backgroundSum) / foregroundWeight;
    const variance = backgroundWeight * foregroundWeight * (backgroundMean - foregroundMean) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      threshold = value;
    }
  }
  return threshold;
}

export function renderDocumentScanFilter(source: HTMLCanvasElement, filter: ScanFilter): HTMLCanvasElement {
  const result = document.createElement('canvas');
  result.width = source.width;
  result.height = source.height;
  const context = result.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('فیلتر تصویر قابل آماده‌سازی نیست.');
  context.drawImage(source, 0, 0);
  if (filter === 'original') return result;

  const image = context.getImageData(0, 0, result.width, result.height);
  const data = image.data;
  const histogram = filter === 'bw' ? new Uint32Array(256) : null;
  const luminances = filter === 'bw' ? new Uint8Array(result.width * result.height) : null;
  for (let pixel = 0, index = 0; pixel < data.length; pixel += 4, index += 1) {
    const luminance = Math.round(data[pixel] * 0.299 + data[pixel + 1] * 0.587 + data[pixel + 2] * 0.114);
    if (histogram && luminances) {
      histogram[luminance] += 1;
      luminances[index] = luminance;
      continue;
    }
    if (filter === 'grayscale') {
      const adjusted = clamp((luminance - 128) * 1.12 + 128, 0, 255);
      data[pixel] = adjusted;
      data[pixel + 1] = adjusted;
      data[pixel + 2] = adjusted;
      continue;
    }
    const saturation = filter === 'document' ? 0.62 : 1.12;
    const contrast = filter === 'document' ? 1.24 : 1.12;
    const brightness = filter === 'document' ? 8 : 2;
    for (let channel = 0; channel < 3; channel += 1) {
      const enhanced = (data[pixel + channel] - luminance) * saturation
        + (luminance - 128) * contrast + 128 + brightness;
      data[pixel + channel] = clamp(enhanced, 0, 255);
    }
  }

  if (histogram && luminances) {
    const threshold = otsuThreshold(histogram, luminances.length);
    for (let pixel = 0, index = 0; pixel < data.length; pixel += 4, index += 1) {
      const value = luminances[index] >= threshold ? 255 : 0;
      data[pixel] = value;
      data[pixel + 1] = value;
      data[pixel + 2] = value;
    }
  }
  context.putImageData(image, 0, 0);
  return result;
}
