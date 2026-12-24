export type ScanPoint = { x: number; y: number };
export type ScanCorners = [ScanPoint, ScanPoint, ScanPoint, ScanPoint];


export type CoverCrop = { x: number; y: number; width: number; height: number };

/** Normalized source rectangle that exactly fills a target viewport with object-fit: cover. */
export function getCoverCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
): CoverCrop {
  if (![sourceWidth, sourceHeight, targetWidth, targetHeight].every(value => Number.isFinite(value) && value > 0)) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  const sourceAspect = sourceWidth / sourceHeight;
  const targetAspect = targetWidth / targetHeight;
  if (sourceAspect > targetAspect) {
    const width = targetAspect / sourceAspect;
    return { x: (1 - width) / 2, y: 0, width, height: 1 };
  }
  const height = sourceAspect / targetAspect;
  return { x: 0, y: (1 - height) / 2, width: 1, height };
}

export function mapCropPointToSource(point: ScanPoint, crop: CoverCrop): ScanPoint {
  return {
    x: clamp(crop.x + point.x * crop.width, 0, 1),
    y: clamp(crop.y + point.y * crop.height, 0, 1),
  };
}

export function mapCropQuadToSource(points: ScanCorners, crop: CoverCrop): ScanCorners {
  return points.map(point => mapCropPointToSource(point, crop)) as ScanCorners;
}

export type ScanDetectionFrame = {
  quad: ScanCorners | null;
  confidence?: number;
  sharp: number;
  sig: number[];
};

export type AutoCaptureState = {
  smooth: ScanCorners | null;
  since: number;
  lostAt: number;
  captured: number[] | null;
};

export type AutoCaptureStep = {
  state: 'search' | 'partial' | 'ready' | 'done';
  quad?: ScanCorners;
  progress?: number;
  shoot?: boolean;
  next: AutoCaptureState;
};

export const INITIAL_AUTO_CAPTURE_STATE: AutoCaptureState = {
  smooth: null,
  since: 0,
  lostAt: 0,
  captured: null,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distance = (a: ScanPoint, b: ScanPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function order(points: ScanPoint[]): ScanCorners {
  if (points.length !== 4) throw new Error('برای مرتب‌سازی سند دقیقاً چهار گوشه لازم است.');
  const pick = (score: (point: ScanPoint) => number) => points.reduce((best, point) =>
    score(point) < score(best) ? point : best,
  );
  const tl = pick((point) => point.x + point.y);
  const tr = pick((point) => point.y - point.x);
  const br = pick((point) => -point.x - point.y);
  const bl = pick((point) => point.x - point.y);
  const chosen = [tl, tr, br, bl];
  if (new Set(chosen).size === 4) return chosen as ScanCorners;

  const center = points.reduce((sum, point) => ({
    x: sum.x + point.x / 4,
    y: sum.y + point.y / 4,
  }), { x: 0, y: 0 });
  const angular = [...points].sort((a, b) =>
    Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x),
  );
  let topLeftIndex = 0;
  for (let index = 1; index < angular.length; index += 1) {
    if (angular[index].x + angular[index].y < angular[topLeftIndex].x + angular[topLeftIndex].y) topLeftIndex = index;
  }
  const rotated = [...angular.slice(topLeftIndex), ...angular.slice(0, topLeftIndex)];
  const cross = (rotated[1].x - rotated[0].x) * (rotated[2].y - rotated[1].y)
    - (rotated[1].y - rotated[0].y) * (rotated[2].x - rotated[1].x);
  if (cross < 0) rotated.splice(1, 3, rotated[3], rotated[2], rotated[1]);
  return rotated as ScanCorners;
}

export function angleOk(points: ScanCorners, threshold = 0.5): boolean {
  return points.every((point, index) => {
    const previous = points[(index + 3) % 4];
    const next = points[(index + 1) % 4];
    const ax = previous.x - point.x;
    const ay = previous.y - point.y;
    const bx = next.x - point.x;
    const by = next.y - point.y;
    const denominator = Math.hypot(ax, ay) * Math.hypot(bx, by);
    if (denominator < 1e-8) return false;
    return Math.abs((ax * bx + ay * by) / denominator) < threshold;
  });
}

function meanAbsoluteDifference(first: number[], second: number[]): number {
  if (!first.length || first.length !== second.length) return Number.POSITIVE_INFINITY;
  let total = 0;
  for (let index = 0; index < first.length; index += 1) total += Math.abs(first[index] - second[index]);
  return total / first.length;
}

function normalizedQuadArea(points: ScanCorners): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const next = points[(index + 1) % points.length];
    area += points[index].x * next.y - next.x * points[index].y;
  }
  return Math.abs(area) / 2;
}

function plausibleDetection(frame: ScanDetectionFrame): frame is ScanDetectionFrame & { quad: ScanCorners } {
  if (!frame.quad || (frame.confidence ?? 1) < 0.42) return false;
  const points = frame.quad;
  if (!angleOk(points, 0.62)) return false;
  const area = normalizedQuadArea(points);
  if (area < 0.16 || area > 0.82) return false;
  const minEdge = Math.min(...points.map((point, index) => distance(point, points[(index + 1) % 4])));
  if (minEdge < 0.12) return false;
  return true;
}

export function step(
  frame: ScanDetectionFrame,
  now: number,
  previous: AutoCaptureState = INITIAL_AUTO_CAPTURE_STATE,
): AutoCaptureStep {
  const next: AutoCaptureState = {
    smooth: previous.smooth ? previous.smooth.map((point) => ({ ...point })) as ScanCorners : null,
    since: previous.since,
    lostAt: previous.lostAt,
    captured: previous.captured ? [...previous.captured] : null,
  };

  if (!plausibleDetection(frame)) {
    next.lostAt ||= now;
    next.since = now;
    if (now - next.lostAt > 500) {
      next.smooth = null;
      next.captured = null;
    }
    return { state: 'search', next };
  }

  next.lostAt = 0;
  const moved = !next.smooth || frame.quad.some((point, index) =>
    distance(point, next.smooth![index]) > 0.012,
  );
  next.smooth = moved
    ? frame.quad.map((point) => ({ ...point })) as ScanCorners
    : next.smooth!.map((point, index) => ({
      x: point.x * 0.7 + frame.quad![index].x * 0.3,
      y: point.y * 0.7 + frame.quad![index].y * 0.3,
    })) as ScanCorners;

  const inside = next.smooth.every((point) =>
    point.x > 0.028 && point.x < 0.972 && point.y > 0.028 && point.y < 0.972,
  );
  if (next.captured && meanAbsoluteDifference(frame.sig, next.captured) > 14) {
    next.captured = null;
    next.since = now;
  }
  if (moved || !inside || frame.sharp < 40) next.since = now;

  if (!inside) return { state: 'partial', quad: next.smooth, next };
  if (next.captured) return { state: 'done', quad: next.smooth, next };

  const progress = clamp((now - next.since) / 900, 0, 1);
  const shoot = progress >= 1 && frame.sharp >= 40;
  if (shoot) next.captured = [...frame.sig];
  return { state: 'ready', quad: next.smooth, progress, shoot, next };
}
