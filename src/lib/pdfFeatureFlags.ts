/**
 * Universal file picker rollout.
 * Default-off: enable only by setting VITE_FEATURE_UNIVERSAL_FILE_PICKER=true
 * in a non-production preview environment after its PR tests pass.
 */
export const UNIVERSAL_FILE_PICKER_ENABLED = import.meta.env.VITE_FEATURE_UNIVERSAL_FILE_PICKER === 'true';

export const PDF_STUDIO_STAMP_PICKER_ENABLED = import.meta.env.VITE_FEATURE_PDF_STUDIO_STAMP_PICKER === 'true';

export const PDF_STUDIO_SAMPLE_PICKER_ENABLED = import.meta.env.VITE_FEATURE_PDF_STUDIO_SAMPLE_PICKER === 'true';

export const FILE_MANAGER_UPLOAD_PICKER_ENABLED = import.meta.env.VITE_FEATURE_FILE_MANAGER_UPLOAD_PICKER === 'true';

export const FILE_MANAGER_DIRECTORY_PICKER_ENABLED = import.meta.env.VITE_FEATURE_FILE_MANAGER_DIRECTORY_PICKER === 'true';

export const FILE_MANAGER_PORTABLE_ZIP_PICKER_ENABLED = import.meta.env.VITE_FEATURE_FILE_MANAGER_PORTABLE_ZIP_PICKER === 'true';

export const DOCUMENT_EXTRACTION_PICKER_ENABLED = import.meta.env.VITE_FEATURE_DOCUMENT_EXTRACTION_PICKER === 'true';

export const AI_WORKSPACE_PICKER_ENABLED = import.meta.env.VITE_FEATURE_AI_WORKSPACE_PICKER === 'true';

export const FILE_MANAGER_PORTABLE_DIRECTORY_PICKER_ENABLED = import.meta.env.VITE_FEATURE_FILE_MANAGER_PORTABLE_DIRECTORY_PICKER === 'true';
