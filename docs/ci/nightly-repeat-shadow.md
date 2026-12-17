# Measuring repeat nightly builds (shadow only)

This offline report looks for a second **successful, scheduled** CI run on exactly the same main commit after an earlier such run finished. It does not change CI, make a reuse decision or download any artifact. Manual/release/PR builds and reruns do not count. No new token, package or CI permission is needed.

From the repository root, use a recent GitHub CLI with ordinary read access:

```sh
gh api --paginate --slurp 'repos/andrew05060414/pxview/actions/workflows/ci.yml/runs?branch=main&event=schedule&per_page=100' | node scripts/ci/nightly-repeat-shadow.cjs
node --test scripts/ci/nightly-repeat-shadow.test.cjs
```

For a bounded window append `&created=YYYY-MM-DD..YYYY-MM-DD` to the quoted endpoint. Runs outside that window do not count as prior successes. Input is the unmodified REST response (one page or an array of pages). Empty evidence means zero observations, not that the workflow was healthy.

`observationSeconds` sums each qualifying run’s start-to-last-update window. `sameShaObservationSeconds` is the corresponding sum for repeated SHAs, each linked by IDs to prior evidence. These are **not** billed minutes, job durations, time saved, or elapsed time on a calendar. Queued jobs, delayed metadata updates and overlapping runs can distort them. Compare job logs and runner minutes before drawing cost conclusions.

Repeat candidates are not interchangeable builds. In particular, CI runs `pod install`; an unchanged Git SHA alone cannot freeze dependency resolution or the GitHub-hosted runner image. iOS does not upload a reusable simulator artifact in this workflow. Before considering any future reuse: collect a week of shadow data; verify runner/toolchain and locked dependencies, matching successful native jobs, immutable digest and artifact retention for the correct build; keep regular cold builds and full manual/release builds. Keep rebuilding whenever proof is missing.
