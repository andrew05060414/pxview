#!/usr/bin/env node
'use strict';

// Read-only shadow measurement, not a CI gate. See the usage below.
const fs = require('node:fs');
const REPO = 'andrew05060414/pxview';
const FILE = '.github/workflows/ci.yml';
const MAIN_PATHS = new Set([FILE, FILE + '@main', FILE + '@refs/heads/main']);

function summarize(pages) {
  if (!Array.isArray(pages)) pages = [pages];
  const seen = new Set();
  const runs = [];
  for (const page of pages) {
    if (!page || !Array.isArray(page.workflow_runs)) throw Error('Expected GitHub REST workflow_runs pages');
    for (const r of page.workflow_runs) {
      if (!r || r.event !== 'schedule' || r.status !== 'completed' || r.conclusion !== 'success' ||
          r.head_branch !== 'main' || !MAIN_PATHS.has(r.path) || r.repository?.full_name !== REPO ||
          r.head_repository?.full_name !== REPO || r.run_attempt !== 1 ||
          !Number.isSafeInteger(r.id) || r.id <= 0 || !/^[0-9a-f]{40}$/.test(r.head_sha) || seen.has(r.id)) continue;
      const start = Date.parse(r.run_started_at);
      const end = Date.parse(r.updated_at);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
      seen.add(r.id);
      runs.push({ id: r.id, sha: r.head_sha, start, end });
    }
  }
  runs.sort((a, b) => a.start - b.start || a.id - b.id);
  const earliestFinish = new Map();
  const repeats = [];
  let totalMs = 0;
  let candidateMs = 0;
  for (const r of runs) {
    const elapsed = r.end - r.start;
    totalMs += elapsed;
    const prior = earliestFinish.get(r.sha);
    if (prior && prior.end < r.start) {
      repeats.push({ runId: r.id, sha: r.sha, priorRunId: prior.id,
        observedWindowSeconds: elapsed / 1000 });
      candidateMs += elapsed;
    }
    if (!prior || r.end < prior.end) earliestFinish.set(r.sha, r);
  }
  return { qualifyingRuns: runs.length, distinctShas: earliestFinish.size,
    observationSeconds: totalMs / 1000, sameShaObservationSeconds: candidateMs / 1000, repeats };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(summarize(JSON.parse(fs.readFileSync(0, 'utf8'))), null, 2));
  } catch (err) {
    console.error('Cannot summarize workflow history:', err.message);
    process.exitCode = 1;
  }
}

module.exports = { summarize };
