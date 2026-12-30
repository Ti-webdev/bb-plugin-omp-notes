import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { summaryKey, summaryRequest, waitForSummary } from './summary';
import { groupByAdvisor } from './groups';

test('a summary uses only its advisor’s notes and follows the actual model unless overridden', () => {
  const first = { advisor: 'Reviewer', provider: 'one', model: 'models/a', text: 'First', time: 1, severity: '' };
  const [group] = groupByAdvisor([first, {...first, advisor:'Other', text:'Unrelated'}, {...first, text:'Second', time:2}]);
  const auto = summaryRequest(group, '')!;
  assert.deepEqual(auto, {model:'one/models/a', advisor:'Reviewer', notes:['First','Second']});
  const custom = summaryRequest(group, 'two/b')!;
  assert.equal(custom.model, 'two/b');
  assert.notEqual(summaryKey('thread', auto), summaryKey('thread', custom));
  assert.notEqual(summaryKey('thread', auto), summaryKey('thread', summaryRequest([first], '')!));
  assert.equal(summaryRequest(group, 'off'), undefined);
  assert.equal(summaryRequest([{...first, provider:undefined}], ''), undefined);
  assert.equal(summaryRequest([first,{...first, provider:'two'}], ''), undefined);
});

test('a slow advisor outlives the UI wait and its result is still delivered', async () => {
  const work = Promise.withResolvers<string>();
  assert.deepEqual(await waitForSummary(work.promise, 1), { pending: true });
  work.resolve('Wait for Retry-After');
  assert.equal(await waitForSummary(work.promise), 'Wait for Retry-After');
});
