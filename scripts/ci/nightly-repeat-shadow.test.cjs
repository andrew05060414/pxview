'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { summarize } = require('./nightly-repeat-shadow.cjs');
const repo = { full_name: 'andrew05060414/pxview' };
function run(id, start, end, overrides = {}) {
  const stamp = sec => new Date(Date.UTC(2026, 0, 1, 0, 0, sec)).toISOString();
  return { id, head_sha: 'a'.repeat(40), repository: repo, head_repository: repo,
    head_branch: 'main', event: 'schedule', path: '.github/workflows/ci.yml',
    run_attempt: 1, status: 'completed', conclusion: 'success',
    run_started_at: stamp(start), updated_at: stamp(end), ...overrides };
}
const page = (...runs) => ({workflow_runs: runs});
test('sorts paginated history, deduplicates ids, requires a previous completion', () => {
  const third = run(3, 50, 60);
  const result = summarize([page(third, run(2, 10, 20)), page(third, run(1, 0, 40), run(4, 30, 35, {head_sha:'b'.repeat(40)}))]);
  assert.equal(result.qualifyingRuns, 4);
  assert.equal(result.distinctShas, 2);
  assert.equal(result.observationSeconds, 65);
  assert.deepEqual(result.repeats, [{runId:3, sha:'a'.repeat(40), priorRunId:2, observedWindowSeconds:10}]);
  assert.equal(result.sameShaObservationSeconds, 10);
});
test('only initial successful scheduled runs of this repo, branch and workflow', () => {
  const changes = [{event:'pull_request'}, {event:'workflow_dispatch'}, {run_attempt:2}, {head_branch:'other'},
    {path:'.github/workflows/release.yml'}, {conclusion:'failure'}, {status:'in_progress'},
    {repository:null}, {head_repository:{full_name:'other/fork'}}, {head_sha:'bad'}, {id:0},
    {updated_at:'invalid'}, {run_started_at:'2099-01-01T00:00:00Z'}];
  const result = summarize(page(run(1,0,5), ...changes.map((o,i) => run(i+2,20,30,o))));
  assert.equal(result.qualifyingRuns,1);
  assert.deepEqual(result.repeats,[]);
});
test('equal timestamps are ambiguous, invalid top-level shape fails', () => {
  assert.deepEqual(summarize(page(run(1,0,10),run(2,10,15))).repeats, []);
  assert.throws(() => summarize({}), /Expected/);
  assert.throws(() => summarize([null]), /Expected/);
});
test('supports unqualified and REST ref-qualified paths, never tags/other refs', () => {
  const file = '.github/workflows/ci.yml';
  const refs = ['', '@main', '@refs/heads/main', '@release', '@refs/tags/main', '@refs/pull/1/merge'];
  const result = summarize(page(...refs.map((ref,i) => run(i+1,i*10,i*10+5,{path:file+ref}))));
  assert.equal(result.qualifyingRuns, 3);
  assert.deepEqual(result.repeats.map(r => r.runId),[2,3]);
});
