export interface PdfEvidenceTextItem {
  str?: unknown;
  width?: unknown;
  height?: unknown;
  transform?: ArrayLike<number>;
}
export interface PdfEvidenceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PdfEvidenceSegment {
  start: number;
  end: number;
  sourceText: string;
  box: PdfEvidenceBox | null;
}
export interface PdfPageEvidenceIndex {
  pageNumber: number;
  normalizedText: string;
  segments: PdfEvidenceSegment[];
}
export interface PdfFieldEvidenceMatch {
  key: string;
  value: string;
  quotedText: string;
  pageNumber: number;
  boundingBox: PdfEvidenceBox;
  sourceMethod: 'pdf_text';
}

const normalizeCharacter = (value: string): string => {
  const normalized = value.normalize('NFKC')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/ـ/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E]/g, '');
  return Array.from(normalized).map(character => character.toLocaleLowerCase('fa')).join('');
};

export const normalizePdfEvidenceText = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  let result = '';
  for (const character of Array.from(String(value))) {
    const normalized = normalizeCharacter(character);
    for (const part of Array.from(normalized)) {
      if (/\s/u.test(part)) {
        if (result && !result.endsWith(' ')) result += ' ';
      } else {
        result += part;
      }
    }
  }
  return result.trim();
};

const multiplyMatrices = (left: ArrayLike<number>, right: ArrayLike<number>): number[] => {
  const [a, b, c, d, e, f] = Array.from(left);
  const [g, h, i, j, k, l] = Array.from(right);
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
};

const boxForTextItem = (
  item: PdfEvidenceTextItem,
  viewportTransform: ArrayLike<number>,
): PdfEvidenceBox | null => {
  if (!item.transform || item.transform.length !== 6) return null;
  const width = item.width;
  const height = item.height;
  if (typeof width !== 'number' || typeof height !== 'number' ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const transform = multiplyMatrices(viewportTransform, item.transform);
  if (!transform.every(Number.isFinite)) return null;
  const [a, b, c, d, e, f] = transform;
  const xLength = Math.hypot(a, b);
  const yLength = Math.hypot(c, d);
  if (xLength <= 0 || yLength <= 0) return null;
  const ux = a / xLength, uy = b / xLength;
  const vx = c / yLength, vy = d / yLength;
  const points = [
    [e, f],
    [e + ux * width, f + uy * width],
    [e + ux * width + vx * height, f + uy * width + vy * height],
    [e + vx * height, f + vy * height],
  ];
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const right = Math.max(...xs), bottom = Math.max(...ys);
  if (![x, y, right, bottom].every(Number.isFinite) || right <= x || bottom <= y) return null;
  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    width: Math.round((right - x) * 100) / 100,
    height: Math.round((bottom - y) * 100) / 100,
  };
};

export const buildPdfPageEvidenceIndex = (
  pageNumber: number,
  items: readonly PdfEvidenceTextItem[],
  viewportTransform: ArrayLike<number>,
): PdfPageEvidenceIndex => {
  const segments: PdfEvidenceSegment[] = [];
  let normalizedText = '';
  for (const item of items) {
    const sourceText = typeof item.str === 'string' ? item.str : '';
    const normalized = normalizePdfEvidenceText(sourceText);
    if (!normalized) continue;
    if (normalizedText) normalizedText += ' ';
    const start = normalizedText.length;
    normalizedText += normalized;
    segments.push({
      start,
      end: normalizedText.length,
      sourceText,
      box: boxForTextItem(item, viewportTransform),
    });
  }
  return { pageNumber, normalizedText, segments };
};

export const findPdfFieldEvidence = (
  key: string,
  value: unknown,
  pages: readonly PdfPageEvidenceIndex[],
): PdfFieldEvidenceMatch | null => {
  const needle = normalizePdfEvidenceText(value);
  if (needle.length < 2) return null;
  for (const page of pages) {
    let offset = page.normalizedText.indexOf(needle);
    while (offset >= 0) {
      const end = offset + needle.length;
      const selected = page.segments.filter(segment => segment.start < end && segment.end > offset);
      const boxes = selected.map(segment => segment.box).filter((box): box is PdfEvidenceBox => box !== null);
      if (selected.length && boxes.length === selected.length) {
        const x = Math.min(...boxes.map(box => box.x));
        const y = Math.min(...boxes.map(box => box.y));
        const right = Math.max(...boxes.map(box => box.x + box.width));
        const bottom = Math.max(...boxes.map(box => box.y + box.height));
        return {
          key,
          value: String(value).trim(),
          quotedText: selected.map(segment => segment.sourceText).join(' ').trim().slice(0, 4000),
          pageNumber: page.pageNumber,
          boundingBox: {
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
            width: Math.round((right - x) * 100) / 100,
            height: Math.round((bottom - y) * 100) / 100,
          },
          sourceMethod: 'pdf_text',
        };
      }
      offset = page.normalizedText.indexOf(needle, offset + 1);
    }
  }
  return null;
};

export const mapPdfFieldEvidence = (
  values: Record<string, unknown> | null | undefined,
  pages: readonly PdfPageEvidenceIndex[],
): PdfFieldEvidenceMatch[] => Object.entries(values || {})
  .map(([key, value]) => findPdfFieldEvidence(key, value, pages))
  .filter((item): item is PdfFieldEvidenceMatch => item !== null);
