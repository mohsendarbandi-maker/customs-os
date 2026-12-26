export type DocumentAnchor = { token: string; x: number; y: number; weight: number };
export type DocumentPageFeatures = {
  tokens: string[];
  anchors: DocumentAnchor[];
  numericShapes: string[];
  textLength: number;
};
export type RecognitionFieldMapping = {
  id?: string;
  field_key: string;
  page_number: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type RecognitionSample = {
  id: string;
  document_type: string;
  sample_name: string;
  source_filename: string;
  page_count: number;
  features: { version?: number; pages?: DocumentPageFeatures[] };
  field_mappings?: RecognitionFieldMapping[];
  masking_applied?: boolean;
  created_at?: string;
};


const STOP_WORDS = new Set([
  'و', 'در', 'به', 'از', 'با', 'برای', 'این', 'آن', 'می', 'شود', 'شده', 'است', 'را',
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'of', 'to', 'in', 'on',
  'شرکت', 'شماره', 'تاریخ', 'نام', 'آدرس', 'تلفن', 'کد', 'صفحه', 'نسخه', 'مهر',
]);

export function normalizeRecognitionText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .toLocaleLowerCase('fa')
    .replace(/[^\p{L}\p{N}./:-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const tokenize = (value: string) => normalizeRecognitionText(value)
  .split(' ')
  .map((token) => token.trim())
  .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
  .slice(0, 500);


export function anonymizeDocumentPageFeatures(
  features: DocumentPageFeatures,
  maskTerms: string[] = [],
): DocumentPageFeatures {
  const terms = maskTerms.flatMap((term) => normalizeRecognitionText(term).split(/\s+/u)).filter(Boolean);
  const shouldMask = (value: string) => {
    const normalized = normalizeRecognitionText(value);
    return !normalized || /\d{2,}/u.test(normalized) ||
      /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/iu.test(value.trim()) ||
      /^(?:\+?\d[\d ()-]{7,}\d)$/u.test(value.trim()) ||
      /^(?:\d{1,2}[./-]){1,2}\d{2,4}$/u.test(value.trim()) ||
      terms.some((term) => normalized.includes(term));
  };
  return {
    tokens: features.tokens.filter((token) => !shouldMask(token)).slice(0, 500),
    anchors: features.anchors.filter((anchor) => !shouldMask(anchor.token)).slice(0, 500),
    numericShapes: [],
    textLength: Math.max(0, Math.min(100000, Math.floor(features.textLength || 0))),
  };
}

function numericShape(value: string): string[] {
  const digits = normalizeRecognitionText(value).match(/\d+/g) || [];
  return [...new Set(digits.map((digits) => digits.length >= 12 ? 'digits_12_plus' : 'digits_' + digits.length))].slice(0, 12);
}

export function buildDocumentPageFeatures(
  items: Array<{ str?: string; transform?: number[]; width?: number }>,
  pageWidth: number,
  pageHeight: number,
): DocumentPageFeatures {
  const words: DocumentAnchor[] = [];
  const allText: string[] = [];
  for (const item of items) {
    const text = typeof item.str === 'string' ? item.str : '';
    if (!text.trim()) continue;
    allText.push(text);
    const parts = tokenize(text);
    const transform = item.transform || [];
    const x = pageWidth > 0 && typeof transform[4] === 'number' ? Math.max(0, Math.min(1, transform[4] / pageWidth)) : 0.5;
    const y = pageHeight > 0 && typeof transform[5] === 'number' ? Math.max(0, Math.min(1, 1 - transform[5] / pageHeight)) : 0.5;
    for (const token of parts) words.push({ token, x, y, weight: Math.min(3, 1 + Math.log2(Math.max(1, parts.length))) });
  }
  const counts = new Map<string, number>();
  words.forEach((word) => counts.set(word.token, (counts.get(word.token) || 0) + 1));
  const tokens = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 80)
    .map(([token]) => token);
  const anchors = words
    .filter((word) => tokens.includes(word.token))
    .slice(0, 100);
  const text = allText.join(' ');
  return { tokens, anchors, numericShapes: numericShape(text), textLength: text.length };
}

export function buildDocumentPageFeaturesFromText(
  text: string,
  words?: Array<{ text?: string; bbox?: { x0: number; y0: number; x1: number; y1: number }; confidence?: number }>,
  pageWidth = 1,
  pageHeight = 1,
): DocumentPageFeatures {
  const tokens = [...new Set(tokenize(text))].slice(0, 80);
  const anchors: DocumentAnchor[] = [];
  for (const word of words || []) {
    const wordTokens = tokenize(word.text || '');
    const box = word.bbox;
    for (const token of wordTokens) {
      if (!tokens.includes(token)) continue;
      anchors.push({
        token,
        x: box ? Math.max(0, Math.min(1, ((box.x0 + box.x1) / 2) / Math.max(1, pageWidth))) : 0.5,
        y: box ? Math.max(0, Math.min(1, ((box.y0 + box.y1) / 2) / Math.max(1, pageHeight))) : 0.5,
        weight: Math.max(0.5, Math.min(3, (word.confidence || 70) / 35)),
      });
    }
  }
  return { tokens, anchors: anchors.slice(0, 100), numericShapes: numericShape(text), textLength: text.length };
}

function pageSimilarity(candidate: DocumentPageFeatures, sample: DocumentPageFeatures): number {
  const left = new Set(candidate.tokens || []);
  const right = new Set(sample.tokens || []);
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  const tokenCoverage = intersection / Math.max(1, Math.min(left.size, right.size));
  const tokenPrecision = intersection / Math.max(1, Math.max(left.size, right.size));
  const sampleAnchors = (sample.anchors || []).filter((anchor) => left.has(anchor.token));
  const candidateAnchors = candidate.anchors || [];
  let layoutScore = 0;
  let layoutMatches = 0;
  for (const expected of sampleAnchors.slice(0, 30)) {
    const actual = candidateAnchors.find((anchor) => anchor.token === expected.token);
    if (!actual) continue;
    const distance = Math.hypot(actual.x - expected.x, actual.y - expected.y);
    layoutScore += Math.max(0, 1 - distance / 0.45);
    layoutMatches += 1;
  }
  layoutScore = layoutMatches ? layoutScore / layoutMatches : 0;
  const sampleNumbers = sample.numericShapes || [];
  const numberOverlap = (candidate.numericShapes || []).filter((shape) => sampleNumbers.includes(shape)).length;
  const numberScore = numberOverlap / Math.max(1, sampleNumbers.length);
  // Laboratory features intentionally redact numeric identifiers. When the saved
  // sample consequently has no anchors/numeric shapes, compare both token sets
  // instead of dividing by the smaller set (which makes short unrelated pages
  // score as a perfect match and complete receipt pages fail to match reliably).
  if (!sampleAnchors.length && !sampleNumbers.length) {
    return Math.max(0, Math.min(1, tokenPrecision * 0.9 + tokenCoverage * 0.1));
  }
  return Math.max(0, Math.min(1, tokenCoverage * 0.62 + layoutScore * 0.28 + numberScore * 0.1));
}

export function scoreRecognitionSample(candidate: DocumentPageFeatures, sample: RecognitionSample): number {
  const samplePages = sample.features?.pages || [];
  if (!samplePages.length) return 0;
  const scores = samplePages.map((page) => pageSimilarity(candidate, page)).sort((a, b) => b - a);
  const best = scores[0] || 0;
  const second = scores[1] || 0;
  return Math.max(0, Math.min(1, best * 0.75 + second * 0.25));
}

/** Returns the closest sample page so its field rectangles can be applied to a live page. */
export function matchRecognitionSamplePage(
  candidate: DocumentPageFeatures,
  samples: RecognitionSample[],
  minimumConfidence = 0.45,
): { sample: RecognitionSample; samplePageNumber: number; confidence: number } | null {
  type RankedMatch = {
    sample: RecognitionSample;
    samplePageNumber: number;
    fieldSignature: string;
    confidence: number;
  };
  const ranked: RankedMatch[] = samples.flatMap(sample =>
    (sample.features?.pages || []).flatMap((page, index) => {
      const samplePageNumber = index + 1;
      const fieldSignature = (sample.field_mappings || [])
        .filter(mapping => mapping.page_number === samplePageNumber)
        .map(mapping => [
          mapping.field_key,
          Number(mapping.x).toFixed(3),
          Number(mapping.y).toFixed(3),
          Number(mapping.width).toFixed(3),
          Number(mapping.height).toFixed(3),
        ].join(':'))
        .sort()
        .join('|');
      return fieldSignature ? [{
        sample,
        samplePageNumber,
        fieldSignature,
        confidence: pageSimilarity(candidate, page),
      }] : [];
    }),
  ).sort((a, b) => b.confidence - a.confidence);
  const winner = ranked[0];
  if (!winner || winner.confidence < minimumConfidence) return null;
  const nearMatches = ranked.filter(other =>
    other.confidence >= winner.confidence - 0.05 &&
    other.sample.document_type === winner.sample.document_type &&
    other.samplePageNumber === winner.samplePageNumber,
  );
  const competing = ranked.slice(1).filter(other => other.confidence >= winner.confidence - 0.05);
  // A repeated page with the exact same field signature is safe to resolve to
  // the first page: the rectangles are identical. Different mapped page layouts
  // remain ambiguous and must never be copied onto the wrong live page.
  const ambiguousPage = competing.some(other =>
    other.sample.document_type !== winner.sample.document_type ||
    (other.samplePageNumber !== winner.samplePageNumber &&
      other.fieldSignature !== winner.fieldSignature),
  );
  if (ambiguousPage) return null;

  // Merge complementary rectangles from separate examples of the same form
  // page, but never silently choose between two examples that map the same
  // field. Duplicate/overlapping field maps remain ambiguous for manual review.
  const nearSampleIds = new Set(nearMatches.map(match => match.sample.id));
  const distinctSampleIds = nearSampleIds.size;
  if (distinctSampleIds > 1) {
    const seenKeys = new Set<string>();
    for (const match of nearMatches) {
      for (const mapping of match.sample.field_mappings || []) {
        if (mapping.page_number !== match.samplePageNumber) continue;
        if (seenKeys.has(mapping.field_key)) return null;
        seenKeys.add(mapping.field_key);
      }
    }
  }

  const mappingsByField = new Map<string, RecognitionFieldMapping>();
  for (const match of nearMatches) {
    for (const mapping of match.sample.field_mappings || []) {
      if (mapping.page_number !== match.samplePageNumber || mappingsByField.has(mapping.field_key)) continue;
      mappingsByField.set(mapping.field_key, { ...mapping, page_number: winner.samplePageNumber });
    }
  }
  const mergedSample = nearMatches.length > 1
    ? { ...winner.sample, field_mappings: [...mappingsByField.values()] }
    : winner.sample;
  return { sample: mergedSample, samplePageNumber: winner.samplePageNumber, confidence: winner.confidence };
}

export function recognizeDocumentPage(
  candidate: DocumentPageFeatures,
  samples: RecognitionSample[],
): { documentType: string; confidence: number; sampleId: string } | null {
  const ranked = samples
    .map((sample) => ({ sample, confidence: scoreRecognitionSample(candidate, sample) }))
    .sort((a, b) => b.confidence - a.confidence);
  const winner = ranked[0];
  if (!winner || winner.confidence < 0.2) return null;
  return { documentType: winner.sample.document_type, confidence: winner.confidence, sampleId: winner.sample.id };
}

export function estimateJpegBytesFromSamples(samples: Array<{ bytes: number; area: number }>, pageAreas: number[], fallbackBytes: number): {
  low: number; expected: number; high: number; sampledPages: number;
} {
  const valid = samples.filter((sample) => sample.bytes > 0 && sample.area > 0);
  const ratios = valid.map((sample) => sample.bytes / sample.area).sort((a, b) => a - b);
  const median = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0;
  const estimate = pageAreas.reduce((sum, area) => sum + area * median, 0);
  const expected = Math.max(fallbackBytes, estimate);
  return {
    low: Math.round(expected * 0.78),
    expected: Math.round(expected),
    high: Math.round(expected * 1.28),
    sampledPages: valid.length,
  };
}
