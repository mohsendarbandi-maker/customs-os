import { useEffect, useState } from 'react';
import { cloudflareCaseSelectorApi, CloudflareCaseSelectorError, type CaseSelectorDeclaration, type CaseSelectorRow as CloudflareCaseSelectorRow } from '../lib/cloudflareCaseSelector';
import { formatCaseDisplayName } from '../lib/shared/case-display';

export type CaseSelectorClient = { id: string; name: string; national_id?: string | null };
export type { CaseSelectorDeclaration } from '../lib/cloudflareCaseSelector';
export type CaseSelectorRow = CloudflareCaseSelectorRow & { display_name: string };

export const useCaseSelectorData = (organizationId?: string) => {
  const [clients, setClients] = useState<CaseSelectorClient[]>([]);
  const [vessels, setVessels] = useState<Array<{ id: string; name: string; imo_number?: string | null; flag_code?: string | null; shipping_line_id?: string | null }>>([]);
  const [rows, setRows] = useState<CaseSelectorRow[]>([]);
  const [declarations, setDeclarations] = useState<CaseSelectorDeclaration[]>([]);
  const [customsComplete, setCustomsComplete] = useState<Record<string, boolean>>({});
  const [checklistStatus, setChecklistStatus] = useState<'available' | 'not_migrated'>('not_migrated');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!organizationId) {
      setClients([]); setVessels([]); setRows([]); setDeclarations([]);
      setCustomsComplete({}); setLoading(false); return;
    }
    (async () => {
      setLoading(true); setError('');
      try {
        const result = await cloudflareCaseSelectorApi.load();
        if (cancelled) return;
        setClients(result.clients);
        setVessels(result.vessels);
        setRows(result.shipments.map((row) => ({
          ...row,
          display_name: formatCaseDisplayName({
            cargo_count: row.cargo_count,
            cargo_count_unit: row.cargo_count_unit,
            client_name: row.client_name,
            vessel_name: row.vessel_name,
          }),
        })));
        setDeclarations(result.declarations);
        // Checklist completion is not in the D1 API yet; never infer it.
        setCustomsComplete({});
        setChecklistStatus('not_migrated');
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof CloudflareCaseSelectorError
          ? cause.message
          : 'دریافت اطلاعات پرونده از Cloudflare ناموفق بود. این بخش بعد از رفع مشکل دوباره قابل استفاده است.');
        setClients([]); setVessels([]); setRows([]); setDeclarations([]); setCustomsComplete({});
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [organizationId]);

  return { clients, vessels, rows, declarations, customsComplete, checklistStatus, loading, error };
};
