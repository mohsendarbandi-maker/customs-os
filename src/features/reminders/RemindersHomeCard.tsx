import React from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
export const RemindersHomeCard: React.FC = () => (
  <Link to="/reminders" className="flex items-center gap-3 rounded-2xl border app-border bg-[var(--surface)] p-4 text-sm">
    <Bell size={18} className="app-muted" />
    <span>یادآورها در حال انتقال به Cloudflare هستند.</span>
  </Link>
);
