import { describe, expect, it } from 'vitest';
import {
  getScanCoverCrop,
  scanSourceCornersToView,
  scanViewCornersToSource,
} from './scannerGeometry';
import type { ScanCorners } from './scannerState';

describe('full-screen scanner cover geometry', () => {
  const corners: ScanCorners = [
    { x: 0.08, y: 0.08 },
    { x: 0.92, y: 0.08 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 },
  ];

  it('crops a landscape camera frame to a portrait phone viewport', () => {
    const crop = getScanCoverCrop(1920, 1080, 390, 844);
    expect(crop.width).toBeCloseTo(0.259, 2);
    expect(crop.height).toBeCloseTo(1, 5);
    expect(crop.left).toBeCloseTo((1 - crop.width) / 2, 5);
    expect(crop.top).toBe(0);
  });

  it('maps viewport corners to the camera source and back without drift', () => {
    const crop = getScanCoverCrop(1920, 1080, 390, 844);
    const source = scanViewCornersToSource(corners, crop);
    const restored = scanSourceCornersToView(source, crop);
    restored.forEach((point, index) => {
      expect(point.x).toBeCloseTo(corners[index].x, 8);
      expect(point.y).toBeCloseTo(corners[index].y, 8);
    });
  });

  it('preserves the full frame when source and viewport aspects are identical', () => {
    expect(getScanCoverCrop(390, 844, 390, 844)).toEqual({
      left: 0, top: 0, width: 1, height: 1,
    });
  });

  it('keeps detected points outside the visible crop outside the viewport', () => {
    const crop = getScanCoverCrop(1920, 1080, 390, 844);
    const outside = scanSourceCornersToView([
      { x: 0.05, y: 0.1 },
      { x: 0.4, y: 0.1 },
      { x: 0.4, y: 0.9 },
      { x: 0.05, y: 0.9 },
    ], crop);
    expect(outside[0].x).toBeLessThan(0);
  });
});
