import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { hostContract, note, type Note } from './contract';
import { summaryKey, summaryRequest, waitForSummary } from './summary';

export const rpcContract = defineRpcContract({
  summary: {
    input: z.strictObject({ threadId: z.string().min(1), messageId: z.string().min(1), advisor: z.string().min(1) }),
    output: z.union([z.string(), z.object({pending: z.literal(true)}), z.null()]),
  },
  notes: {
    input: z.object({ threadId: z.string() }),
    output: z.object({ byMessage: z.record(z.string(), z.array(note)), running: z.boolean(), previewLines: z.number().optional() }),
  },
});

export default function (bb: BbPluginApi) {
  const { threads, environments } = bb.sdk;
  const host = bb.hosts.experimental_client({ contract: hostContract });
  const settings = bb.settings.define({
    summaryModel: {
      type: 'string', label: 'Summary model', default: '',
      description: 'Leave blank for each advisor’s model, enter provider/model or use off. Summaries require OMP Advisors and consume tokens.',
      experimental_schema: z.string().max(1024).regex(/^(?:off|[^/\s]+\/[^\r\n]+)?$/),
    },
  });
  const { kv } = bb.storage;
  const recent = new Map<string, { hostId: string; messages: Record<string, Note[]> }>();
  const pending = new Map<string, Promise<string>>();
  const slots = [Promise.resolve(), Promise.resolve()];
  const shutdown = new AbortController();
  bb.onDispose(() => shutdown.abort());
  bb.experimental_hooks.on('thread.delete_finalize', async ({threadId}) => {
    recent.delete(threadId);
    for (const key of await kv.list(`summary:${threadId}:`)) await kv.delete(key);
    return {action:'proceed'};
  });
  bb.rpc.register(rpcContract, {
    async summary({ threadId, messageId, advisor }) {
      // Only summarize material from a server-resolved message, never client-supplied prompts.
      const thread = recent.get(threadId);
      if (!thread || !Object.hasOwn(thread.messages, messageId)) return null;
      const group = thread.messages[messageId].filter(n => n.advisor === advisor);
      if (!group.length) return null;
      const { summaryModel } = await settings.get();
      const request = summaryRequest(group, summaryModel);
      if (!request) return null;
      const key = summaryKey(threadId, request);
      const cached = await kv.get<string>(key);
      if (cached) return cached;
      const existing = pending.get(key);
      if (existing) return waitForSummary(existing);
      // Two serial lanes bound the number of concurrent OMP processes.
      const work = slots.shift()!.then(async () => {
        const active = recent.get(threadId);
        const latest = active?.messages[messageId]?.filter(n => n.advisor === advisor);
        const current = latest && summaryRequest(latest, (await settings.get()).summaryModel);
        if (shutdown.signal.aborted || active?.hostId !== thread.hostId || !current || summaryKey(threadId, current) !== key) {
          throw new Error('Summary no longer requested');
        }
        const location = await bb.sdk.plugins.callRpc({ pluginId: 'omp-advisors', method: 'summaryRuntime',
          input: null, outputSchema: z.string().min(1), signal: shutdown.signal });
        const text = await host.call('summarize', {location, ...request}, {
          hostId: thread.hostId, signal: shutdown.signal, timeoutMs: 305_000,
        });
        if (recent.has(threadId)) await kv.set(key, text);
        return text;
      }).finally(() => pending.delete(key));
      slots.push(work.then(() => {}, () => {}));
      pending.set(key, work);
      return waitForSummary(work);
    },
    async notes({ threadId }) {
      const byMessage: Record<string, Note[]> = {};
      const thread = await threads.get({ threadId });
      if (thread.providerId !== 'acp-omp' || !thread.environmentId) return { byMessage, running: false };
      const { hostId } = await environments.get({ environmentId: thread.environmentId });
      if (!hostId) return { byMessage, running: false };
      const running = thread.status === 'active' || thread.status === 'starting';
      const turns: { start: number; turnId: string; session: string }[] = [];
      let afterSeq: number | undefined;
      do {
        const events = await threads.events.list({ threadId, types: ['turn/started'], afterSeq });
        for (const event of events) {
          if (event.type !== 'turn/started' || event.scope.kind !== 'turn') continue;
          turns.push({ start: event.createdAt, turnId: event.scope.turnId, session: event.data.providerThreadId ?? '' });
        }
        afterSeq = events.length === 100 ? events[99].seq : undefined;
      } while (afterSeq !== undefined);
      const notes = new Map<string, Note[]>();
      for (const { session } of turns) {
        if (notes.has(session) || !z.uuid().safeParse(session).success) continue;
        notes.set(session, await host.call('notes', session, { hostId }));
      }
      if (![...notes.values()].some(list => list.length)) return { byMessage, running };
      const messages = new Map<string, {id: string; time: number}[]>();
      const query = { threadId, deferContent: true, beforeAnchorSeq: undefined as number | undefined, beforeAnchorId: undefined as string | undefined };
      for (;;) {
        const page = await threads.timeline(query);
        for (const row of page.rows) {
          if (row.kind !== 'conversation' || row.role !== 'assistant' || !row.turnId) continue;
          const list = messages.get(row.turnId) ?? [];
          list.push({ id: row.id, time: row.createdAt });
          messages.set(row.turnId, list);
        }
        const cursor = page.timelinePage.olderCursor;
        if (!cursor) break;
        query.beforeAnchorId = cursor.anchorId;
        query.beforeAnchorSeq = cursor.anchorSeq;
      }
      for (const [index, turn] of turns.entries()) {
        const rows = messages.get(turn.turnId)?.sort((a,b) => a.time - b.time);
        if (!rows?.length) continue;
        const until = turns[index + 1]?.start ?? Infinity;
        for (const n of notes.get(turn.session) ?? []) {
          if (n.time < turn.start || n.time >= until) continue;
          const target = rows.find(row => row.time >= n.time) ?? rows[rows.length - 1];
          (byMessage[target.id] ??= []).push(n);
        }
      }
      recent.delete(threadId);
      if (recent.size >= 16) recent.delete(recent.keys().next().value!);
      recent.set(threadId, {hostId, messages: byMessage});
      const previewLines = await bb.sdk.plugins.callRpc({pluginId:'omp-advisors',method:'previewLines',input:{threadId},outputSchema:z.number()}).catch(()=>0);
      return { byMessage, running, previewLines };
    },
  });
}
