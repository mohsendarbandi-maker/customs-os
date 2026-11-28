import { useEffect, useState } from 'react';
import { cloudflareCaseSelectorApi, type CaseSelectorDeclaration, type CaseSelectorRow as ApiCaseSelectorRow, type CaseSelectorClient as ApiCaseSelectorClient, type CaseSelectorVessel } from '../lib/cloudflareCaseSelector';
import { formatCaseDisplayName } from '../lib/shared/case-display';

export type CaseSelectorClient = ApiCaseSelectorClient;
export type { CaseSelectorDeclaration };
export type CaseSelectorRow = ApiCaseSelectorRow & { display_name: string };

export const useCaseSelectorData = (organizationId?: string) => {
  const [clients, setClients] = useState<CaseSelectorClient[]>([]);
  const [vessels, setVessels] = useState<CaseSelectorVessel[]>([]);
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
      setCustomsComplete({}); setLoading(false);
      return;
    }
    (async () => {
      setLoading(true); setError('');
      try {
        const result = await cloudflareCaseSelectorApi.load();
        if (cancelled) return;
        setClients(result.clients);
        setVessels(result.vessels);
        setRows(result.shipments.map(row => ({
          ...row,
          display_name: formatCaseDisplayName({
            cargo_count: row.cargo_count,
            cargo_count_unit: row.cargo_count_unit,
            client_name: row.client_name,
            vessel_name: row.vessel_name,
          }),
        })));
        setDeclarations(result.declarations);
        setCustomsComplete({});
        setChecklistStatus('not_migrated');
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error
          ? cause.message
          : 'دریافت اطلاعات صاحبان کالا و پرونده‌ها از Cloudflare ناموفق بود.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [organizationId]);

  return { clients, vessels, rows, declarations, customsComplete, checklistStatus, loading, error };
};
