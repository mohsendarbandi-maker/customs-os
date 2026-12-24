import type { ScanCorners, ScanPoint } from './scannerState';

export type ScanCoverCrop = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * Maps the visible part of a source camera frame when it is rendered with
 * object-fit: cover into a viewport. All values are normalized to the source.
 */
export function getScanCoverCrop(
  sourceWidth: number,
  sourceHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): ScanCoverCrop {
  if (sourceWidth < 1 || sourceHeight < 1 || viewportWidth < 1 || viewportHeight < 1) {
    return { left: 0, top: 0, width: 1, height: 1 };
  }
  const scale = Math.max(viewportWidth / sourceWidth, viewportHeight / sourceHeight);
  const width = Math.min(1, viewportWidth / (sourceWidth * scale));
  const height = Math.min(1, viewportHeight / (sourceHeight * scale));
  return {
    left: (1 - width) / 2,
    top: (1 - height) / 2,
    width,
    height,
  };
}

export function scanViewPointToSource(point: ScanPoint, crop: ScanCoverCrop): ScanPoint {
  return {
    x: crop.left + point.x * crop.width,
    y: crop.top + point.y * crop.height,
  };
}

export function scanSourcePointToView(point: ScanPoint, crop: ScanCoverCrop): ScanPoint {
  return {
    x: (point.x - crop.left) / crop.width,
    y: (point.y - crop.top) / crop.height,
  };
}

export function scanViewCornersToSource(corners: ScanCorners, crop: ScanCoverCrop): ScanCorners {
  return corners.map((point) => scanViewPointToSource(point, crop)) as ScanCorners;
}

export function scanSourceCornersToView(corners: ScanCorners, crop: ScanCoverCrop): ScanCorners {
  return corners.map((point) => scanSourcePointToView(point, crop)) as ScanCorners;
}
