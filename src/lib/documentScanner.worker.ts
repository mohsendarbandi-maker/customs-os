/// <reference lib="webworker" />

type Point = { x: number; y: number };
type Quad = [Point, Point, Point, Point];
type WorkerRequest = {
  id: number;
  type: 'detect' | 'process';
  width: number;
  height: number;
  pixels: ArrayBuffer;
  corners?: Quad;
  filter?: 'original' | 'color' | 'document' | 'grayscale' | 'bw';
};
type CvApi = any;

let cvPromise: Promise<CvApi> | null = null;

async function getCv(): Promise<CvApi> {
  if (!cvPromise) {
    cvPromise = (async () => {
      const imported = await import('@techstark/opencv-js');
      let cv: any = (imported as any).default ?? imported;
      if (cv instanceof Promise) cv = await cv;
      if (cv?.Mat) return cv;
      await new Promise<void>((resolve, reject) => {
        const previous = cv?.onRuntimeInitialized;
        const timeout = setTimeout(() => reject(new Error('راه‌اندازی موتور OpenCV بیش از حد طول کشید.')), 45_000);
        cv.onRuntimeInitialized = () => {
          clearTimeout(timeout);
          try { if (typeof previous === 'function') previous(); } catch {}
          resolve();
        };
        cv.onAbort = (reason: unknown) => {
          clearTimeout(timeout);
          reject(new Error(String(reason || 'بارگذاری WebAssembly ناموفق بود.')));
        };
      });
      return cv;
    })();
  }
  return cvPromise;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function orderPoints(points: Point[]): Quad {
  const pick = (score: (point: Point) => number) => points.reduce((best, point) =>
    score(point) < score(best) ? point : best,
  );
  const tl = pick((point) => point.x + point.y);
  const tr = pick((point) => point.y - point.x);
  const br = pick((point) => -point.x - point.y);
  const bl = pick((point) => point.x - point.y);
  if (new Set([tl, tr, br, bl]).size === 4) return [tl, tr, br, bl];

  const center = points.reduce((sum, point) => ({
    x: sum.x + point.x / 4,
    y: sum.y + point.y / 4,
  }), { x: 0, y: 0 });
  const result = [...points].sort((a, b) =>
    Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x),
  );
  let start = 0;
  for (let index = 1; index < result.length; index += 1) {
    if (result[index].x + result[index].y < result[start].x + result[start].y) start = index;
  }
  const rotated = [...result.slice(start), ...result.slice(0, start)];
  const cross = (rotated[1].x - rotated[0].x) * (rotated[2].y - rotated[1].y)
    - (rotated[1].y - rotated[0].y) * (rotated[2].x - rotated[1].x);
  if (cross < 0) rotated.splice(1, 3, rotated[3], rotated[2], rotated[1]);
  return rotated as Quad;
}

function rightAngles(points: Quad): boolean {
  return points.every((point, index) => {
    const a = points[(index + 3) % 4];
    const b = points[(index + 1) % 4];
    const ax = a.x - point.x;
    const ay = a.y - point.y;
    const bx = b.x - point.x;
    const by = b.y - point.y;
    const denominator = Math.hypot(ax, ay) * Math.hypot(bx, by);
    return denominator > 1e-8 && Math.abs((ax * bx + ay * by) / denominator) < 0.55;
  });
}

function edgeSideCoverage(edge: any, quad: Quad): { average: number; minimum: number } {
  const pixels = edge.data as Uint8Array;
  const width = edge.cols as number;
  const height = edge.rows as number;
  if (!pixels || !width || !height) return { average: 0, minimum: 0 };
  const coverage: number[] = [];
  for (let side = 0; side < 4; side += 1) {
    const start = quad[side], end = quad[(side + 1) % 4];
    const dx = end.x - start.x, dy = end.y - start.y;
    let hits = 0;
    const samples = 36;
    for (let sample = 1; sample <= samples; sample += 1) {
      const ratio = sample / (samples + 1);
      const x = start.x + dx * ratio, y = start.y + dy * ratio;
      let supported = false;
      for (let offsetY = -3; offsetY <= 3 && !supported; offsetY += 1) {
        for (let offsetX = -3; offsetX <= 3; offsetX += 1) {
          const px = Math.round(x + offsetX), py = Math.round(y + offsetY);
          if (px >= 0 && px < width && py >= 0 && py < height && pixels[py * width + px] > 0) {
            supported = true;
            break;
          }
        }
      }
      if (supported) hits += 1;
    }
    coverage.push(hits / samples);
  }
  return { average: coverage.reduce((sum, value) => sum + value, 0) / 4, minimum: Math.min(...coverage) };
}

function detect(cv: CvApi, image: ImageData) {
  const owned: any[] = [];
  const keep = <T>(value: T): T => { owned.push(value); return value; };
  try {
    const src = keep(cv.matFromImageData(image));
    const gray = keep(new cv.Mat());
    const bin = keep(new cv.Mat());
    const edge = keep(new cv.Mat());
    const kernel = keep(cv.Mat.ones(5, 5, cv.CV_8U));
    const lap = keep(new cv.Mat());
    const mean = keep(new cv.Mat());
    const std = keep(new cv.Mat());

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.Laplacian(gray, lap, cv.CV_64F);
    cv.meanStdDev(lap, mean, std);
    const sharp = Math.pow(Number(std.data64F?.[0] ?? 0), 2);

    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    cv.threshold(gray, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, kernel);
    cv.Canny(gray, edge, 40, 120);
    cv.dilate(edge, edge, kernel);

    let best: Quad | null = null;
    let bestScore = 0;
    let bestConfidence = 0;

    for (const candidate of [bin, edge]) {
      const contourInput = keep(candidate.clone());
      const list = keep(new cv.MatVector());
      const hierarchy = keep(new cv.Mat());
      cv.findContours(contourInput, list, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

      for (let index = 0; index < list.size(); index += 1) {
        const contour = list.get(index);
        const hull = new cv.Mat();
        const approximation = new cv.Mat();
        try {
          cv.convexHull(contour, hull, false, true);
          cv.approxPolyDP(hull, approximation, 0.02 * cv.arcLength(hull, true), true);

          if (approximation.rows !== 4) continue;
          const area = cv.contourArea(approximation);
          const ratio = area / (src.cols * src.rows);
          const fill = cv.contourArea(contour) / Math.max(1, area);
          if (ratio < 0.16 || ratio > 0.82 || fill < 0.72) continue;

          const values = approximation.data32S;
          const quad = orderPoints([
            { x: values[0], y: values[1] },
            { x: values[2], y: values[3] },
            { x: values[4], y: values[5] },
            { x: values[6], y: values[7] },
          ]);
          if (!rightAngles(quad)) continue;
          // Ignore page-shaped background frames and incomplete edges. All four sides
          // must be visible in the Canny edge map before a candidate can auto-capture.
          const marginX = src.cols * 0.028, marginY = src.rows * 0.028;
          if (quad.some(point => point.x <= marginX || point.x >= src.cols - marginX
            || point.y <= marginY || point.y >= src.rows - marginY)) continue;
          const widthEstimate = (distance(quad[0], quad[1]) + distance(quad[3], quad[2])) / 2;
          const heightEstimate = (distance(quad[0], quad[3]) + distance(quad[1], quad[2])) / 2;
          const aspect = widthEstimate / Math.max(1, heightEstimate);
          // Accept portrait pages, receipts and landscape cards, but not a whole-table
          // or camera-frame rectangle whose geometry is unrelated to a document.
          if (aspect < 0.28 || aspect > 2.45) continue;
          const support = edgeSideCoverage(edge, quad);
          if (support.minimum < 0.18 || support.average < 0.42) continue;
          const edgeConfidence = support.average * 0.58 + support.minimum * 0.42;
          const sizePenalty = 1 - Math.max(0, ratio - 0.58) * 1.65;
          const score = Math.sqrt(ratio) * fill * edgeConfidence * Math.max(0.25, sizePenalty);
          if (score > bestScore) {
            bestScore = score;
            bestConfidence = edgeConfidence * Math.max(0.45, sizePenalty);
            best = quad.map((point) => ({ x: point.x / src.cols, y: point.y / src.rows })) as Quad;
          }
        } finally {
          contour.delete();
          hull.delete();
          approximation.delete();
        }
      }
    }

    let sig = new Float32Array(64 * 64);
    if (best) {
      const sourcePoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2, best.flatMap((point) => [
        point.x * src.cols, point.y * src.rows,
      ])));
      const targetPoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, 64, 0, 64, 64, 0, 64]));
      const transform = keep(cv.getPerspectiveTransform(sourcePoints, targetPoints));
      const thumbnail = keep(new cv.Mat());
      cv.warpPerspective(gray, thumbnail, transform, new cv.Size(64, 64), cv.INTER_AREA, cv.BORDER_REPLICATE);
      sig = Float32Array.from(thumbnail.data, (value: number) => value);
    }
    return { quad: best, confidence: bestConfidence, sharp, sig };
  } finally {
    for (let index = owned.length - 1; index >= 0; index -= 1) {
      try { owned[index]?.delete?.(); } catch {}
    }
  }
}

function scanColor(cv: CvApi, source: any) {
  const owned: any[] = [];
  const keep = <T>(value: T): T => { owned.push(value); return value; };
  try {
    const rgb = keep(new cv.Mat());
    const channels = keep(new cv.MatVector());
    const enhancedChannels = keep(new cv.MatVector());
    const kernel = keep(cv.Mat.ones(7, 7, cv.CV_8U));
    cv.cvtColor(source, rgb, cv.COLOR_RGBA2RGB);
    cv.split(rgb, channels);

    for (let index = 0; index < 3; index += 1) {
      const channel = keep(channels.get(index));
      const small = keep(new cv.Mat());
      const background = keep(new cv.Mat());
      const size = new cv.Size(Math.max(1, Math.round(channel.cols / 8)), Math.max(1, Math.round(channel.rows / 8)));
      cv.resize(channel, small, size, 0, 0, cv.INTER_AREA);
      cv.dilate(small, small, kernel);
      cv.medianBlur(small, small, 21);
      const samples = Array.from(small.data as Uint8Array).sort((a, b) => a - b);
      const paper = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.9))] ?? 220;
      const floor = keep(new cv.Mat(small.rows, small.cols, small.type(), new cv.Scalar(paper * 0.65)));
      cv.max(small, floor, small);
      cv.resize(small, background, channel.size(), 0, 0, cv.INTER_LINEAR);
      cv.divide(channel, background, channel, 255);
      channel.convertTo(channel, -1, 255 / 190, -40 * 255 / 190);
      enhancedChannels.push_back(channel);
    }

    cv.merge(enhancedChannels, rgb);
    const blur = keep(new cv.Mat());
    const output = keep(new cv.Mat());
    cv.GaussianBlur(rgb, blur, new cv.Size(0, 0), 1.2);
    cv.addWeighted(rgb, 1.4, blur, -0.4, 0, rgb);
    cv.cvtColor(rgb, output, cv.COLOR_RGB2RGBA);
    return output.clone();
  } finally {
    for (let index = owned.length - 1; index >= 0; index -= 1) {
      try { owned[index]?.delete?.(); } catch {}
    }
  }
}

function applyFilter(cv: CvApi, source: any, filter: string) {
  if (filter === 'color') return scanColor(cv, source);
  const owned: any[] = [];
  const keep = <T>(value: T): T => { owned.push(value); return value; };
  try {
    if (filter === 'original') return source.clone();
    const gray = keep(new cv.Mat());
    cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
    if (filter === 'bw') cv.threshold(gray, gray, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    if (filter === 'document') {
      const enhanced = keep(new cv.Mat());
      cv.convertScaleAbs(gray, enhanced, 1.24, 8);
      cv.cvtColor(enhanced, gray, cv.COLOR_GRAY2RGBA);
      return gray.clone();
    }
    const result = keep(new cv.Mat());
    cv.cvtColor(gray, result, cv.COLOR_GRAY2RGBA);
    return result.clone();
  } finally {
    for (let index = owned.length - 1; index >= 0; index -= 1) {
      try { owned[index]?.delete?.(); } catch {}
    }
  }
}

function processScanImage(cv: CvApi, image: ImageData, corners: Quad, filter: string) {
  const owned: any[] = [];
  const keep = <T>(value: T): T => { owned.push(value); return value; };
  try {
    const source = keep(cv.matFromImageData(image));
    const pixels = corners.map((point) => ({ x: point.x * source.cols, y: point.y * source.rows })) as Quad;
    const outputWidth = Math.max(distance(pixels[0], pixels[1]), distance(pixels[3], pixels[2]));
    const outputHeight = Math.max(distance(pixels[0], pixels[3]), distance(pixels[1], pixels[2]));
    const scale = Math.min(1, 2200 / Math.max(outputWidth, outputHeight));
    const width = Math.max(2, Math.round(outputWidth * scale));
    const height = Math.max(2, Math.round(outputHeight * scale));
    if (width < 40 || height < 40) throw new Error('محدوده برش خیلی کوچک است؛ چهار گوشه را دوباره تنظیم کنید.');

    const sourcePoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2, pixels.flatMap((point) => [point.x, point.y])));
    const targetPoints = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width, 0, width, height, 0, height]));
    const transform = keep(cv.getPerspectiveTransform(sourcePoints, targetPoints));
    const warped = keep(new cv.Mat());
    cv.warpPerspective(source, warped, transform, new cv.Size(width, height), cv.INTER_CUBIC, cv.BORDER_REPLICATE);

    const filtered = keep(applyFilter(cv, warped, filter));
    const pixelsOut = new Uint8ClampedArray(filtered.data);
    return { width: filtered.cols, height: filtered.rows, pixels: pixelsOut };
  } finally {
    for (let index = owned.length - 1; index >= 0; index -= 1) {
      try { owned[index]?.delete?.(); } catch {}
    }
  }
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;
workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (!request || !Number.isInteger(request.id)) return;
  try {
    const cv = await getCv();
    const image = new ImageData(new Uint8ClampedArray(request.pixels), request.width, request.height);
    if (request.type === 'detect') {
      const result = detect(cv, image);
      const signature = result.sig;
      workerScope.postMessage({
        id: request.id, type: 'detected',
        quad: result.quad, confidence: result.confidence, sharp: result.sharp, sig: signature,
      }, [signature.buffer]);
      return;
    }
    if (!request.corners) throw new Error('چهار گوشه سند برای اصلاح تصویر ارسال نشده است.');
    const result = processScanImage(cv, image, request.corners, request.filter || 'color');
    workerScope.postMessage({
      id: request.id, type: 'processed',
      width: result.width, height: result.height, pixels: result.pixels.buffer,
    }, [result.pixels.buffer]);
  } catch (error) {
    workerScope.postMessage({
      id: request.id, type: 'error',
      message: error instanceof Error ? error.message : 'پردازش تصویر اسکن ناموفق بود.',
    });
  }
};
