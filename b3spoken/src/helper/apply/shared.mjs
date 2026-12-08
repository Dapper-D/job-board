// Which of the person's projects were built with someone else.
//
// checkDraft refuses a draft that claims a jointly built project alone, but it only knows a project is joint from
// an explicit `shared: true` on the library entry. The library has no such field of its own and is rewritten
// whenever the resume is read again, so the person's ticks live here, in shared-projects.json beside the other
// files, keyed by project name (not entry id: ids are renumbered on every read). withShared lays them over the
// library at the one place the library is handed to the apply flow, so checkDraft and the draft prompt both see
// the flag. Nothing here logs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureDir, readJson, writeJson } from '../paths.mjs';
import { nameKey, projectName } from './bank.mjs';

const need = dir => { if (typeof dir !== 'string' || !dir) throw new Error('shared: dir is required'); return dir; };
const MAX_PROJECTS = 60;
const keyOf = heading => nameKey(projectName(heading));

export const sharedFile = dir => join(need(dir), 'shared-projects.json');

// Has the person ever answered this? `reviewed` false means no file (first run); `unreadable` means a file is
// there and cannot be used, so every tick may be lost: the panel says so instead of showing an empty list.
export function sharedStatus(dir) {
  const f = sharedFile(dir);
  if (!existsSync(f)) return { reviewed: false, unreadable: false };
  try {
    const raw = JSON.parse(readFileSync(f, 'utf8'));
    return { reviewed: true, unreadable: !Array.isArray(raw?.projects) };
  } catch { return { reviewed: false, unreadable: true }; }
}

export function readShared(dir) {
  const raw = readJson(sharedFile(dir), {});
  const list = Array.isArray(raw?.projects) ? raw.projects : [];
  return [...new Set(list.filter(k => typeof k === 'string' && k.length >= 3 && k.length <= 120))].slice(0, MAX_PROJECTS);
}

// Replaces the whole list: what the person ticked is exactly what is stored.
export function markShared(dir, names) {
  need(dir);
  if (!Array.isArray(names)) throw new Error('shared: needs a list of project names');
  const keys = [...new Set(names.filter(n => typeof n === 'string' && n.length <= 120).map(keyOf).filter(k => k.length >= 3))].slice(0, MAX_PROJECTS);
  ensureDir(dir);
  writeJson(sharedFile(dir), { projects: keys });
  return keys;
}

// A copy of the library with `shared: true` on every entry whose project name was ticked. The stored library is
// never changed. A ticked name that matches no entry does nothing (fails open); the setup panel lists the
// current projects so a stale tick is visible.
export function withShared(dir, library) {
  if (!library || typeof library !== 'object' || !Array.isArray(library.entries)) return library;
  const keys = new Set(readShared(dir));
  if (!keys.size) return library;
  return { ...library, entries: library.entries.map(e => (e && typeof e === 'object' && keys.has(keyOf(e.heading)) ? { ...e, shared: true } : e)) };
}

export function projectList(dir, library) {
  if (!library || !Array.isArray(library.entries)) return [];
  const keys = new Set(readShared(dir));
  const seen = new Set(), out = [];
  for (const e of library.entries) {
    if (!e || e.kind !== 'projects') continue;
    const name = projectName(e.heading), k = nameKey(name);
    if (!name || k.length < 3 || seen.has(k)) continue;
    seen.add(k);
    out.push({ name, shared: keys.has(k) });
  }
  return out;
}
