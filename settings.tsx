import { useEffect, useState } from 'react';
import { experimental_usePluginId, useSdk, useSettings } from '@get-bb/plugin-sdk/app';

export function SummarySettings() {
  const sdk = useSdk();
  const pluginId = experimental_usePluginId();
  const { values, isLoading } = useSettings();
  const current = String(values?.summaryModel ?? '');
  const [hosts, setHosts] = useState<{id: string; name: string}[]>([]);
  const [hostId, setHost] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    sdk.hosts.list({signal: controller.signal}).then(all => {
      const connected = all.filter(h => h.status === 'connected');
      setHosts(connected);
      setHost(connected[0]?.id ?? '');
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load BB machines.'); });
    return () => controller.abort();
  }, [sdk]);
  useEffect(() => {
    if (!hostId) return;
    const controller = new AbortController();
    setError('');
    setModels([]);
    sdk.providers.models({providerId:'acp-omp', hostId, signal:controller.signal}).then(result => {
      if (result.modelLoadError) throw new Error();
      setModels([...new Set(result.models.map(m => m.model))].sort());
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load OMP models.'); });
    return () => controller.abort();
  }, [sdk, hostId]);
  async function change(summaryModel: string) {
    setSaving(true);
    setError('');
    try { await sdk.plugins.updateSettings({pluginId, values: {summaryModel}}); }
    catch { setError('Could not save the summary model.'); }
    finally { setSaving(false); }
  }
  return <div className="flex flex-col gap-2 text-sm">
    {hosts.length > 1 && <label className="flex flex-col gap-1">Model catalog<select className="w-full rounded-md border bg-background p-2" value={hostId} onChange={e => setHost(e.currentTarget.value)}>
      {hosts.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
    </select></label>}
    <label className="flex flex-col gap-1">Summary model
      <select className="w-full rounded-md border bg-background p-2" value={current}
        disabled={isLoading || saving} onChange={e => change(e.currentTarget.value)}>
        <option value="">Use each advisor’s model</option>
        <option value="off">Off — show notes only</option>
        {current && current !== 'off' && !models.includes(current) && <option value={current}>{current}</option>}
        {models.map(model => <option key={model} value={model}>{model}</option>)}
      </select>
    </label>
    <small>This setting applies to all OMP threads. The thread machine sends note text to the selected model. Summaries require OMP Advisors and may incur charges.</small>
    {error && <span role="alert">{error}</span>}
  </div>;
}
