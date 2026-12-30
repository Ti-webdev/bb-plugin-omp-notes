import { useEffect, useRef, useState } from 'react';
import { definePluginApp, Markdown, useRpc, useSettings } from '@get-bb/plugin-sdk/app';
import { SummarySettings } from './settings';
import type { Note } from './contract';
import type { rpcContract } from './server';
import { groupByAdvisor } from './groups';

type Notes = Record<string, Note[]>;
// All visible messages share one request and refresh cycle per thread.
const feeds = new Map<string, {
  listeners: Set<(notes: Notes) => void>;
  notes: Notes;
  previewLines?: number;
  refresh: () => void;
  timer?: number;
}>();

function AdvisorBlock({threadId, messageId, group, lines}: {
  threadId: string; messageId: string; group: Note[]; lines?: number;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { values, isLoading } = useSettings();
  const override = values?.summaryModel;
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<string | null>();
  const { advisor, text } = group[0];
  const revision = group[group.length - 1].time;
  useEffect(() => {
    setSummary(undefined);
  }, [threadId, messageId, advisor, revision, group.length, override]);
  useEffect(() => {
    if (open || summary !== undefined || override === 'off' || isLoading) return;
    let cancelled = false;
    let timer: number;
    let visible = false;
    let waiting = false;
    async function load() {
      if (waiting || cancelled || !visible || ref.current?.open) return;
      waiting = true;
      try {
        const result = await rpc.call('summary', {threadId, messageId, advisor});
        if (cancelled) return;
        if (typeof result === 'string' || result === null) setSummary(result);
        else if (visible) timer = window.setTimeout(load, 100);
      } catch {
        if (!cancelled) setSummary(null);
      } finally { waiting = false; }
    }
    const observer = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer);
      visible = entry.isIntersecting;
      if (visible) timer = window.setTimeout(load, 600);
    });
    observer.observe(ref.current!);
    return () => { cancelled = true; observer.disconnect(); window.clearTimeout(timer); };
  }, [rpc, threadId, messageId, advisor, revision, group.length, override, isLoading, open, summary]);
  const preview = summary || (override !== 'off' || lines ? text : '');
  const previewLines = lines === 1 ? 1 : 2;
  return <details ref={ref} onToggle={event => {
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open && summary === null) setSummary(undefined);
  }} style={{ marginBlock: 4 }}>
    <summary style={{ cursor: 'pointer', display: 'list-item', color: 'var(--muted-foreground)' }}>
      Advisor · {advisor}{group.length > 1 && ` (${group.length})`}
      {!open && !summary && override !== 'off' && <small role="status">
        {summary === null ? ' · summary unavailable' : ' · summarizing…'}
      </small>}
      {!open && preview && <div style={{ display:'-webkit-box', WebkitLineClamp:previewLines,
        WebkitBoxOrient:'vertical', overflow:'hidden', overflowWrap:'break-word', lineHeight:1.4, paddingLeft:13, opacity:0.85 }}>
        <Markdown content={preview} className="text-inherit [&_p]:m-0" />
      </div>}
    </summary>
    {group.map((n, i) => <div key={i} style={{ padding: '6px 12px', overflowWrap: 'anywhere', color: 'var(--foreground)' }}>
      {n.severity && n.severity !== 'concern' && n.severity !== 'nit' && <div style={{ color: 'var(--muted-foreground)' }}>{n.severity}</div>}
      <Markdown content={n.text} />
    </div>)}
  </details>;
}

function AdvisorNotes({ threadId, id }: { threadId: string; id: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const [notes, setNotes] = useState<Notes>({});
  useEffect(() => {
    if (!feeds.has(threadId)) {
      let pending = false;
      feeds.set(threadId, { listeners: new Set(), notes: {}, async refresh() {
        if (pending) return;
        pending = true;
        window.clearTimeout(this.timer);
        try {
          const result = await rpc.call('notes', { threadId });
          if (!this.listeners.size) return;
          this.notes = result.byMessage;
          this.previewLines = result.previewLines;
          for (const update of this.listeners) update(this.notes);
          if (result.running) this.timer = window.setTimeout(() => this.refresh(), 10000);
        } catch (error) {
          console.warn('OMP Notes:', error);
        } finally { pending = false; }
      }});
    }
    const feed = feeds.get(threadId)!;
    feed.listeners.add(setNotes);
    setNotes(feed.notes);
    feed.refresh();
    return () => {
      feed.listeners.delete(setNotes);
      if (!feed.listeners.size) {
        window.clearTimeout(feed.timer);
        feeds.delete(threadId);
      }
    };
  }, [threadId, rpc]);
  if (!notes[id]) return null;
  const lines = feeds.get(threadId)?.previewLines;
  return <div style={{ minWidth: 0, width: '100%', fontSize: 13 }}>
    {groupByAdvisor(notes[id]).map(group =>
      <AdvisorBlock key={group[0].advisor} threadId={threadId} messageId={id} group={group} lines={lines} />)}
  </div>;
}

export default definePluginApp(app => {
  app.slots.settingsSection({id:'summary', title:'Advisor summaries', component:SummarySettings});
  app.slots.experimental_messageMetadata({
    id: 'advisor-notes', placement: 'above',
    component: ({ message }) => message.role === 'assistant'
      ? <AdvisorNotes key={message.threadId} id={message.id} threadId={message.threadId} /> : null,
  });
});
