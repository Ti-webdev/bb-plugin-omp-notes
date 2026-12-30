import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { experimental_defineHostEntry } from '@get-bb/plugin-sdk/host';
import { hostContract, type Note } from './contract';

// Read on the session's machine. Only extracted notes cross the host boundary.
async function loadNotes(id: string) {
  const sessions = path.join(process.env.PI_CODING_AGENT_DIR || process.env.OMP_AGENT_DIR || path.join(os.homedir(), '.omp', 'agent'), 'sessions');
  const notes: Note[] = [];
  for await (const folder of fs.glob(`*/*_${id}`, { cwd: sessions })) {
    const dir = path.join(sessions, folder);
    for (const file of await fs.readdir(dir, { withFileTypes: true })) {
      const match = /^__advisor(?:\.(.+))?\.jsonl$/.exec(file.name);
      if (!file.isFile() || !match) continue;
      const handle = await fs.open(path.join(dir, file.name));
      try {
        for await (const line of handle.readLines()) {
          if (!line.includes('"advise"')) continue;
          let entry;
          try { entry = JSON.parse(line); } catch { continue; } // partial write
          if (entry?.message?.role !== 'assistant' || !Array.isArray(entry.message.content)) continue;
          const time = Date.parse(entry.timestamp);
          if (!Number.isFinite(time)) continue;
          for (const call of entry.message.content) {
            if (call?.type !== 'toolCall' || call.name !== 'advise') continue;
            const args = call.arguments;
            if (typeof args?.note !== 'string' || !args.note.trim()) continue;
            const { provider, model } = entry.message;
            notes.push({ advisor: match[1] || 'OMP', time, text: args.note,
              ...(typeof provider === 'string' && typeof model === 'string' ? { provider, model } : {}),
              severity: typeof args.severity === 'string' ? args.severity : '' });
          }
        }
      } finally { await handle.close(); }
    }
  }
  return notes.sort((a,b) => a.time - b.time);
}

export function readSummary(stdout: string): string {
  let reply;
  try { reply = JSON.parse(stdout); } catch { throw new Error('Invalid OMP summary response'); }
  if (reply?.stopReason !== 'stop') {
    const status = Number.isInteger(reply?.status) ? `HTTP ${reply.status}` : '';
    const reason = ['length', 'aborted', 'toolUse'].includes(reply?.stopReason) ? reply.stopReason : 'error';
    throw new Error(`OMP summary failed: ${status || reason}`);
  }
  if (typeof reply.text !== 'string' || !reply.text.trim()) throw new Error('Empty OMP summary');
  return reply.text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

const run = promisify(execFile);
export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    notes: loadNotes,
    async summarize({location, ...request}, {signal}) {
      const root = path.resolve(os.homedir(), location);
      const bun = path.join(root, 'node_modules/@oven/bun-darwin-aarch64/bin/bun');
      const child = run(bun, ['--no-env-file', '--no-install', path.join(root, 'summary.ts')], {
        cwd: os.homedir(), signal, timeout: 300_000, maxBuffer: 32768, encoding: 'utf8',
      });
      child.child.stdin?.on('error', () => child.child.kill()).end(JSON.stringify(request));
      // Do not forward provider diagnostics or child stderr: they can contain the prompt.
      const { stdout } = await child.catch((error: NodeJS.ErrnoException & { killed?: boolean }) => {
        if (signal.aborted) throw signal.reason;
        throw new Error(`OMP summary process failed: ${error.killed ? 'timeout' : error.code ?? 'unknown'}`);
      });
      return readSummary(stdout);
    },
  },
});
