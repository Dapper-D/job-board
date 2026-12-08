// Which adapter drives a job. Pure lookup. Slice 1 has one adapter (the five one-page boards); Workday and the
// other multi-step systems return null until their adapter exists, so a board that is not supported is never
// silently handled by the wrong one.
import { adapter as onepage, hostOf, onBoard } from './onepage.mjs';

const ADAPTERS = [onepage];

// By job.source first (a supported board name), then by the posting's host. An unsupported source with no
// supported host (workday, icims...) is null.
export function adapterFor(job) {
  const source = String(job?.source ?? '').toLowerCase();
  const bySource = ADAPTERS.find(a => a.handles({ source }));
  if (bySource) return bySource;
  const host = hostOf(job?.url);
  return onBoard(host) ? onepage : null;
}

// The adapter that will drive this job, or null when it cannot. Apply starts a session at the adapter's own form
// address for job.url, while the board's link opens applyUrl || url; when those lead to different forms the
// button would open one page and the link another, so such a job is left to the plain link.
export function drivable(job) {
  const a = adapterFor(job);
  const target = a?.startUrl?.(job);
  if (!target) return null;
  const link = String(job?.applyUrl ?? '');
  if (link && link !== String(job?.url ?? '') && a.startUrl({ ...job, url: link }) !== target) return null;
  return a;
}
