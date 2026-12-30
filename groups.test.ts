import { deepStrictEqual } from 'node:assert';
import { test } from 'node:test';
import { groupByAdvisor } from './groups';

test('interleaved notes stay in chronological order in one block per advisor', () => {
  const notes = [...'GGGQGQGGGGGGGGGGGQQG'].map((advisor, time) => ({ advisor, time, text: String(time), severity: '' }));
  deepStrictEqual(groupByAdvisor(notes), [notes.filter(n => n.advisor === 'G'), notes.filter(n => n.advisor === 'Q')]);
});
