const enabledOnlyWhenExplicitlyTrue = (value: string | undefined): boolean =>
  value?.trim().toLowerCase() === 'true';

export const isPdfPageSelectorUploadEnabled = enabledOnlyWhenExplicitlyTrue;

const buildEnvironment = (import.meta as ImportMeta & {
  readonly env: Record<string, string | undefined>;
}).env;

export const PDF_PAGE_SELECTOR_UPLOADS_ENABLED = isPdfPageSelectorUploadEnabled(
  buildEnvironment.VITE_PDF_PAGE_SELECTOR_UPLOADS,
);
