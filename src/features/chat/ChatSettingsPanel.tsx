import React from 'react';
export type ChatPreferences = {
  theme: 'light' | 'dark'; accent: string; wallpaper: 'plain' | 'dots' | 'grid' | 'soft' | 'blueprint';
  fontSize: 'small' | 'normal' | 'large'; language: 'fa' | 'en'; notificationsEnabled: boolean;
  soundsEnabled: boolean; vibrationEnabled: boolean; sendOnEnter: boolean; compactMode: boolean;
  showSenderNames: boolean; showMessagePreview: boolean;
};
export const DEFAULT_CHAT_PREFERENCES: ChatPreferences = {
  theme: 'light', accent: '#0B7EA4', wallpaper: 'plain', fontSize: 'normal', language: 'fa',
  notificationsEnabled: true, soundsEnabled: true, vibrationEnabled: true, sendOnEnter: true,
  compactMode: false, showSenderNames: true, showMessagePreview: true,
};
export const ChatSettingsPanel: React.FC<{ open: boolean; onClose: () => void }> = ({ open }) =>
  open ? <p className="text-xs app-muted" role="status">تنظیمات چت در حال انتقال به Cloudflare است.</p> : null;
