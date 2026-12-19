import { describe, expect, it } from 'vitest';
import { isPdfPageSelectorUploadEnabled } from './pdfPageSelectorFeature';

describe('PDF page selector upload feature flag', () => {
  it('defaults to off unless the build flag is explicitly true', () => {
    expect(isPdfPageSelectorUploadEnabled(undefined)).toBe(false);
    expect(isPdfPageSelectorUploadEnabled('')).toBe(false);
    expect(isPdfPageSelectorUploadEnabled('false')).toBe(false);
    expect(isPdfPageSelectorUploadEnabled(' true ')).toBe(true);
  });
});
