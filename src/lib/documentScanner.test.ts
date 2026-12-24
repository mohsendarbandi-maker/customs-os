import { describe, expect, it } from 'vitest';
import {
  detectDocumentCorners,
  getPerspectiveTransform,
  otsuThreshold,
  type ScanCorners,
} from './documentScanner';

function syntheticDocumentFrame(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const border = x >= 38 && x <= 282 && y >= 28 && y <= 212
        && (x < 43 || x > 277 || y < 33 || y > 207);
      const value = border ? 24 : 238;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  }
  return { width, height, data } as unknown as ImageData;
}

function mapPoint(transform: number[], x: number, y: number) {
  const denominator = transform[6] * x + transform[7] * y + 1;
  return {
    x: (transform[0] * x + transform[1] * y + transform[2]) / denominator,
    y: (transform[3] * x + transform[4] * y + transform[5]) / denominator,
  };
}

describe('professional document scanner image geometry', () => {
  it('detects the four boundaries of a high-contrast document in a camera frame', () => {
    const detection = detectDocumentCorners(syntheticDocumentFrame(320, 240));
    expect(detection).not.toBeNull();
    expect(detection?.confidence).toBeGreaterThan(0.16);
    const corners = detection!.corners;
    expect(corners[0].x).toBeLessThan(0.2);
    expect(corners[0].y).toBeLessThan(0.2);
    expect(corners[1].x).toBeGreaterThan(0.8);
    expect(corners[1].y).toBeLessThan(0.2);
    expect(corners[2].x).toBeGreaterThan(0.8);
    expect(corners[2].y).toBeGreaterThan(0.8);
    expect(corners[3].x).toBeLessThan(0.2);
    expect(corners[3].y).toBeGreaterThan(0.8);
  });

  it('maps all four output corners back to the manually selected source quadrilateral', () => {
    const corners: ScanCorners = [
      { x: 0.12, y: 0.16 },
      { x: 0.84, y: 0.08 },
      { x: 0.91, y: 0.88 },
      { x: 0.18, y: 0.94 },
    ];
    const transform = getPerspectiveTransform(corners);
    const mapped = [
      mapPoint(transform, 0, 0),
      mapPoint(transform, 1, 0),
      mapPoint(transform, 1, 1),
      mapPoint(transform, 0, 1),
    ];
    mapped.forEach((point, index) => {
      expect(point.x).toBeCloseTo(corners[index].x, 6);
      expect(point.y).toBeCloseTo(corners[index].y, 6);
    });
  });

  it('uses Otsu thresholding to separate dark document text from a light page', () => {
    const histogram = new Uint32Array(256);
    histogram[28] = 1500;
    histogram[238] = 8500;
    expect(otsuThreshold(histogram, 10000)).toBeGreaterThanOrEqual(28);
    expect(otsuThreshold(histogram, 10000)).toBeLessThan(238);
  });
});
