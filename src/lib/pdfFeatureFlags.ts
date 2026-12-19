/**
 * Universal file picker rollout.
 * Default-off: enable only by setting VITE_FEATURE_UNIVERSAL_FILE_PICKER=true
 * in a non-production preview environment after its PR tests pass.
 */
export const UNIVERSAL_FILE_PICKER_ENABLED = import.meta.env.VITE_FEATURE_UNIVERSAL_FILE_PICKER === 'true';
