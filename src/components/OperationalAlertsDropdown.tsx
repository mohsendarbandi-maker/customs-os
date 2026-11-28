import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
type Props = { refreshKey?: string };
export const OperationalAlertsDropdown: React.FC<Props> = () => (
  <Link to="/alerts" className="inline-flex min-h-10 items-center gap-2 rounded-xl border app-border px-3 text-xs app-muted" aria-label="هشدارهای عملیاتی در حال انتقال">
    <AlertTriangle size={15} />هشدارها در حال انتقال
  </Link>
);
