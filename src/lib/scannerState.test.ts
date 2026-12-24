import { describe, expect, it } from 'vitest';
import {
  angleOk,
  getCoverCrop,
  mapCropPointToSource,
  INITIAL_AUTO_CAPTURE_STATE,
  order,
  step,
  type ScanCorners,
} from './scannerState';

describe('scanner corner ordering', () => {
  it('orders shuffled points as top-left, top-right, bottom-right, bottom-left', () => {
    const corners = order([
      { x: 0.84, y: 0.88 },
      { x: 0.12, y: 0.14 },
      { x: 0.16, y: 0.91 },
      { x: 0.89, y: 0.08 },
    ]);
    expect(corners).toEqual([
      { x: 0.12, y: 0.14 },
      { x: 0.89, y: 0.08 },
      { x: 0.84, y: 0.88 },
      { x: 0.16, y: 0.91 },
    ]);
    expect(angleOk(corners)).toBe(true);
  });

  it('rejects duplicate or degenerate corner sets', () => {
    const invalid = [
      { x: 0, y: 0 }, { x: 0.2, y: 0.2 }, { x: 0.4, y: 0.4 }, { x: 0.6, y: 0.6 },
    ] as ScanCorners;
    expect(angleOk(invalid)).toBe(false);
  });
});

describe('scanner auto-capture stability step', () => {
  const quad: ScanCorners = [
    { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 },
  ];
  const frame = { quad, sharp: 90, sig: Array.from({ length: 64 }, (_, index) => index % 20 + 80) };

  it('searches without drawing a box when no page is detected', () => {
    const result = step({ quad: null, sharp: 0, sig: [] }, 100, INITIAL_AUTO_CAPTURE_STATE);
    expect(result.state).toBe('search');
    expect(result.quad).toBeUndefined();
  });

  it('rejects low-confidence contours instead of auto-capturing a background rectangle', () => {
    const weak = step({ ...frame, confidence: 0.2 }, 100, INITIAL_AUTO_CAPTURE_STATE);
    expect(weak.state).toBe('search');
    expect(weak.quad).toBeUndefined();
    const almostEntireFrame = step({ ...frame, quad: [
      { x: 0.01, y: 0.01 }, { x: 0.99, y: 0.01 },
      { x: 0.99, y: 0.99 }, { x: 0.01, y: 0.99 },
    ] as ScanCorners }, 120, INITIAL_AUTO_CAPTURE_STATE);
    expect(almostEntireFrame.state).toBe('search');
    expect(almostEntireFrame.shoot).not.toBe(true);
  });

  it('shows a partial state when the page touches the frame boundary', () => {
    const partial = { ...frame, quad: [
      { x: 0.002, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 },
    ] as ScanCorners };
    const result = step(partial, 200, INITIAL_AUTO_CAPTURE_STATE);
    expect(result.state).toBe('partial');
  });

  it('captures after a stable, sharp quadrilateral has remained still for 900 ms', () => {
    let state = INITIAL_AUTO_CAPTURE_STATE;
    let result = step(frame, 100, state);
    state = result.next;
    result = step(frame, 1000, state);
    state = result.next;
    expect(result.state).toBe('ready');
    expect(result.shoot).toBe(true);
    result = step(frame, 1010, state);
    expect(result.state).toBe('done');
  });

  it('restarts its hold timer after movement or blur', () => {
    let result = step(frame, 100, INITIAL_AUTO_CAPTURE_STATE);
    let state = result.next;
    result = step({ ...frame, quad: frame.quad.map((point) => ({ x: point.x + 0.02, y: point.y })) as ScanCorners }, 500, state);
    expect(result.shoot).not.toBe(true);
    state = result.next;
    result = step({ ...frame, sharp: 20 }, 800, state);
    expect(result.shoot).not.toBe(true);
    state = result.next;
    result = step(frame, 900, state);
    expect(result.shoot).not.toBe(true);
  });

  it('requires a new 900 ms hold after the page signature changes', () => {
    const capturedState = { smooth: quad, since: 100, lostAt: 0, captured: [...frame.sig] };
    const nextPage = { ...frame, sig: frame.sig.map((value) => value + 35) };
    const result = step(nextPage, 1200, capturedState);
    expect(result.shoot).not.toBe(true);
    expect(result.progress).toBe(0);
    expect(result.next.captured).toBeNull();
  });
});


describe('full-screen camera crop mapping', () => {
  it('crops a landscape camera feed to the portrait phone viewport', () => {
    const crop = getCoverCrop(1920, 1080, 390, 844);
    expect(crop.y).toBe(0);
    expect(crop.height).toBe(1);
    expect(crop.width).toBeCloseTo(0.2598, 3);
    expect(crop.x).toBeCloseTo((1 - crop.width) / 2, 5);
  });

  it('maps displayed preview coordinates back to full-resolution camera coordinates', () => {
    const crop = getCoverCrop(1920, 1080, 390, 844);
    const source = mapCropPointToSource({ x: 0.5, y: 0.5 }, crop);
    expect(source.x).toBeCloseTo(0.5, 5);
    expect(source.y).toBeCloseTo(0.5, 5);
    const left = mapCropPointToSource({ x: 0, y: 0.5 }, crop);
    expect(left.x).toBeGreaterThan(0.35);
    expect(left.x).toBeLessThan(0.4);
  });

  it('keeps a matching portrait camera feed uncropped', () => {
    expect(getCoverCrop(390, 844, 390, 844)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});
