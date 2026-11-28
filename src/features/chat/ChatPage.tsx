import React from 'react';
import { CloudflareTransferNotice } from '../../components/CloudflareTransferNotice';
export const ChatPage: React.FC = () => (
  <CloudflareTransferNotice title="چت سازمانی" description="گفتگوها، پیوست‌ها، تماس صوتی، حضور کاربران و همگام‌سازی زنده تا انتقال API پیام‌رسان به Cloudflare موقتاً غیرفعال است. هیچ پیام یا پیوستی ارسال یا حذف نمی‌شود." />
);
export default ChatPage;
