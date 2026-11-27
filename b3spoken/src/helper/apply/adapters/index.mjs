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
