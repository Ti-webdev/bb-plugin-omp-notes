import { deepStrictEqual, rejects, throws } from 'node:assert';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { experimental_createHostEntryHarness } from '@get-bb/plugin-sdk/testing/host';
import entry, { readSummary } from './host';

test('only completed summaries reach the preview; failures expose a reason, not provider data', () => {
  deepStrictEqual(readSummary(JSON.stringify({stopReason:'stop', text:'  **Fix**\n`client.ts`  '})), '**Fix** `client.ts`');
  throws(() => readSummary(JSON.stringify({stopReason:'length', text:'unfinished'})), /failed: length$/);
  throws(() => readSummary(JSON.stringify({stopReason:'error', status:429, text:'private'})), /failed: HTTP 429$/);
});

test('only the requested session on the execution host supplies advisor notes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omp-notes-'));
  const previous = process.env.PI_CODING_AGENT_DIR;
  const host = experimental_createHostEntryHarness(entry);
  try {
    process.env.PI_CODING_AGENT_DIR = dir;
    const id = crypto.randomUUID();
    const session = path.join(dir, 'sessions', 'workspace', `date_${id}`);
    await fs.mkdir(session, { recursive: true });
    const call = { type: 'toolCall', name: 'advise', arguments: { note: 'Review' } };
    const line = JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', message: {
      role: 'assistant', provider: 'pool', model: 'model-a', content: [call],
    } });
    await fs.writeFile(path.join(session, '__advisor.one.jsonl'), `${line}\n{"partial":`);
    deepStrictEqual(await host.experimental_call('notes', id), [{
      advisor: 'one', time: Date.UTC(2026, 0), text: 'Review', severity: '', provider: 'pool', model: 'model-a',
    }]);
    deepStrictEqual(await host.experimental_call('notes', crypto.randomUUID()), []);
    await rejects(host.experimental_call('notes', '*'));
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await host.experimental_dispose();
    await fs.rm(dir, { recursive: true });
  }
});
