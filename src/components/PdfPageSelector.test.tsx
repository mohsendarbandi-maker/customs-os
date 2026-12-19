import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PdfPageSelector, type PdfPageSelectorItem } from './PdfPageSelector';

const actions = {
  onToggleSelection: vi.fn(),
  onChangeLabel: vi.fn(),
  onMovePage: vi.fn(),
  onReorderPage: vi.fn(),
  onRequestAddFiles: vi.fn(),
};

const makePage = (overrides: Partial<PdfPageSelectorItem> = {}): PdfPageSelectorItem => ({
  id: 'page-1',
  documentId: 'document-1',
  pageIndex: 2,
  thumbnail: 'data:image/jpeg;base64,ZmFrZQ==',
  rotation: 90,
  selected: true,
  label: 'بارنامه',
  ...overrides,
});

describe('PdfPageSelector', () => {
  it('renders source file, original page number, editable label, selection state and rotation', () => {
    const markup = renderToStaticMarkup(
      <PdfPageSelector
        pages={[makePage()]}
        documents={[{ id: 'document-1', file: { name: 'bill-of-lading.pdf' } }]}
        {...actions}
      />,
    );

    expect(markup).toContain('bill-of-lading.pdf');
    expect(markup).toContain('صفحه اصلی 3');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('value="بارنامه"');
    expect(markup).toContain('rotate(90deg)');
    expect(markup).toContain('draggable="true"');
    expect(markup).toContain('title="بالا"');
    expect(markup).toContain('title="پایین"');
  });

  it('preserves the empty-state file picker action when there are no pages', () => {
    const markup = renderToStaticMarkup(
      <PdfPageSelector pages={[]} documents={[]} {...actions} />,
    );

    expect(markup).toContain('فایل PDF را به این محیط اضافه کنید');
    expect(markup).toContain('انتخاب فایل');
  });

  it('disables page dragging and movement while busy', () => {
    const markup = renderToStaticMarkup(
      <PdfPageSelector pages={[makePage()]} documents={[]} busy {...actions} />,
    );

    expect(markup).toContain('draggable="false"');
    expect(markup).toContain('disabled=""');
  });
});
