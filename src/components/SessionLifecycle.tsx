import React from 'react';
/**
 * Cross-device revocation signals are not yet exposed by the Cloudflare auth API.
 * Keep this provider hook inert until the authenticated D1 device-session routes exist.
 */
export function SessionLifecycle(): React.ReactElement | null { return null; }
