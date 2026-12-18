import { API } from './config';

export async function getInfo(ds, { noImagery = false } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/info${noImagery ? '?noimg=1' : ''}`);
  if (!r.ok) throw new Error(`info ${r.status}`);
  return r.json();
}

export async function getRegions(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions`);
  if (!r.ok) throw new Error(`regions ${r.status}`);
  return r.json();
}

// Heartbeat. The packaged app (macOS especially) has no window of its own, so
// the server has no other way to know a UI is still attached; it stops itself
// after a long silence. Fire-and-forget -- a failed ping is not an error.
export function ping() {
  return fetch(`${API}/ping`, { method: 'POST' }).catch(() => {});
}

// Stop the server on purpose. The response comes back before it exits.
export async function quitApp() {
  const r = await fetch(`${API}/quit`, { method: 'POST' });
  if (!r.ok) throw new Error(`quit ${r.status}`);
  return r.json();
}

export async function saveRegions(ds, fc) {
  const r = await fetch(`${API}/datasets/${ds}/regions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fc),
  });
  if (!r.ok) throw new Error(`save ${r.status}`);
  return r.json();
}

export async function snap(ds, before, after, moved, exclude = null) {
  const r = await fetch(`${API}/datasets/${ds}/snap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ before, after, moved, exclude }),
  });
  if (!r.ok) throw new Error(`snap ${r.status}: ${await r.text()}`);
  return r.json();
}

export function tileTemplate(ds) {
  return `${API}/datasets/${ds}/tiles/{z}/{x}/{y}.png`;
}

// The shared arc(s) between two explicitly-picked regions. Sends the current
// (possibly already-edited) FC so the arc reflects on-screen geometry. If they
// don't touch, the backend bridges the gap (or resolves an overlap) and returns
// an updated `fc` alongside the arc.
export async function sharedBorder(ds, regionA, regionB, fc, { bridge = false, tol = 40 } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/regions/shared-border`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regionA, regionB, fc, bridge, tol }),
  });
  if (!r.ok) throw new Error(`shared-border ${r.status}: ${await r.text()}`);
  return r.json(); // { regionA, regionB, arcs, bridged, gapPx, touching, fc? }
}

// Where the unclaimed gap between the picked regions is, and how wide it is at
// its widest point -- so the reach circle can sit on the gap, not on a border
// they already share. Sends the current (possibly edited) FC. Reports only;
// changes no geometry.
export async function regionGap(ds, regions, fc, search) {
  const r = await fetch(`${API}/datasets/${ds}/regions/gap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(search != null ? { regions, fc, search } : { regions, fc }),
  });
  if (!r.ok) throw new Error(`gap ${r.status}: ${await r.text()}`);
  return r.json(); // { kind: 'gap'|'apart'|null, centre, width, area, pieces }
}

// Make a set of regions tile cleanly (fill small gaps, remove small overlaps,
// give every pair one shared border). Returns updated FC + shared borders.
// `snapTo` names the region whose edge the new border should land on, leaving
// that region untouched. Null splits the contested ground down the middle.
export async function partitionRegions(ds, regions, fc, tol = 40, snapTo = null,
                                       fillAll = false) {
  const r = await fetch(`${API}/datasets/${ds}/regions/partition`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regions, fc, tol, snapTo, fillAll }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, borders }
}

// Thin the shared border between the picked regions. Returns the updated FC plus
// before/after vertex counts, so the client can show the effect before keeping it.
// method 'even': points `tol` px apart; 'shape': the fewest points that keep the
// outline within `tol` px of where it was. deform: the person agreed the shape
// may deform (a region's area may then change by up to 25%, not 5%).
// exact: one notch of the by-number slider -- exactly the result fewestOptions
// offered at that setting.
export async function resampleRegions(ds, regions, fc, tol = 150, method = 'even', deform = false,
  exact = false) {
  const r = await fetch(`${API}/datasets/${ds}/regions/resample`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regions, fc, tol, method, deform, exact }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, counts, tol }
}

// Combine several regions into one feature. Returns updated FC + the new name.
// With the section outline (hemi) among the picks the backend first answers
// {needsContainerChoice, container, regions}; re-post with intoContainer=true to
// fold the other picks into the outline.
export async function mergeRegions(ds, regions, fc, name, tol = 40, fillAll = false,
                                   intoContainer = false) {
  const r = await fetch(`${API}/datasets/${ds}/regions/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regions, fc, name, tol, fillAll, intoContainer }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, name } | { needsContainerChoice, container, regions }
}

// Cut one region into two along a drawn line. Returns updated FC + the two names.
// Delete the one separate piece of `region` under `point`, keeping the rest.
export async function deleteRegionPart(ds, region, fc, point) {
  const r = await fetch(`${API}/datasets/${ds}/regions/delete-part`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ region, fc, point }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, removedArea, partsLeft }
}

export async function splitRegion(ds, region, fc, points, name) {
  const r = await fetch(`${API}/datasets/${ds}/regions/split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ region, fc, points, name }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, names:[a,b] }
}

// Every number of points Resample points can give -- one region, or the shared
// border of several -- most first, each marked if it deforms the shape:
// { before, options: [{ points, tol, deform }] }. method: 'even' | 'shape'.
export async function resampleOptions(ds, regions, fc, method) {
  const r = await fetch(`${API}/datasets/${ds}/regions/resample-options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regions, fc, method }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Which region a Split line is meant for when none is picked, most likely first
export async function splitCandidates(ds, fc, points, exclude) {
  const r = await fetch(`${API}/datasets/${ds}/regions/split-candidates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, points, exclude }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { names, reason }
}

// Find the leftover void under a clicked point and hand it to the region(s)
// around it. Returns the gap outline (for preview) AND the updated FC, so the
// client can show what it found and commit it without a second round trip.
export async function dissolveGap(ds, fc, point, tol = 40, exclude = null) {
  const r = await fetch(`${API}/datasets/${ds}/regions/dissolve-gap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, point, tol, exclude }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, gap, area, kind, regions }
}

// Circle stray hairlines and remove them: sliver parts of regions and sliver
// voids between them, inside the traced loop. Returns the updated FC plus the
// report (removed/deleted/filled/freed), so preview and commit need one call.
export async function cleanLines(ds, fc, points, { width = 12, exclude = null } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/regions/clean-lines`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, points, width, exclude }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, removed, deleted, filled, covered, freed, area }
}

// Open an arbitrary GeoJSON (by path) as the editable working copy.
export async function loadRegionsFile(ds, path) {
  const r = await fetch(`${API}/datasets/${ds}/regions/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!r.ok) throw new Error(`load ${r.status}: ${await r.text()}`);
  return r.json();
}

// Delete one point of a region's outline, keeping every border joined: a point
// on a shared border goes from both regions, and the rest of that stretch is
// re-spaced to close the gap. A refusal (a junction, the end of a shared
// border, a triangle) comes back as a 422 whose detail says why.
export async function deletePoint(ds, fc, region, point, respace = true) {
  const r = await fetch(`${API}/datasets/${ds}/regions/delete-point`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, region, point, respace }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, removedFrom, respaced, stretch }
}

// Read a region file WITHOUT changing anything: the client asks "add or replace?"
// first. For a file containing hemi, `_hasHemi` and `_damageBeside` ({files,
// features}: damage-only files next to it) let it ask about damage too.
export async function readRegionsFile(ds, path) {
  const r = await fetch(`${API}/datasets/${ds}/regions/read-file`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Region prediction. Starting it returns at once; poll predictState for
// {state: running|done|failed|idle, stage, fc, report, error}.
export async function predictStatus() {
  const r = await fetch(`${API}/predict/status`);
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export async function startPredict(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/regions/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Reads the dataset's transcripts ahead of time; a courtesy, nothing waits on it.
export async function preparePredict(ds, model) {
  const r = await fetch(`${API}/datasets/${ds}/regions/predict/prepare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export async function stopPredict(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/predict/stop`, { method: 'POST' });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export async function predictState(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/predict`);
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Smooth the pixel stairs of an old, unsmoothed prediction just loaded. Changes
// nothing on disk; returns only the smoothed outlines, by index into `fc`:
// { smoothed: [{index, name, geometry}], kept: [names], seconds, eligible }.
// `source`: the file just read, or 'dataset' for the map the dataset opened with.
// Regions anybody edited are never boxy, so never in the answer.
export async function smoothBoxy(ds, fc, source, names = null) {
  const r = await fetch(`${API}/datasets/${ds}/regions/smooth-boxy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, source, names }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// One or several region files combined into the working copy (the pre-load
// checklist's region rows).
export async function loadRegionsMulti(ds, paths) {
  const r = await fetch(`${API}/datasets/${ds}/regions/load-multi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  if (!r.ok) throw new Error(`load ${r.status}: ${await r.text()}`);
  return r.json();
}

// Save, choosing the file. With no `path` the native Save dialog opens (on the
// machine running FiveAtlas). Returns the normal save result plus `exported`,
// or { cancelled } / { refused, message, suggested } -- an original region file
// is never overwritten, and nothing is written in that case.
export async function saveRegionsAs(ds, fc, path = null) {
  const r = await fetch(`${API}/datasets/${ds}/regions/save-as`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, path }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// The file Save also writes, if Save as picked one: { path }.
export async function getSaveTarget(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/save-target`);
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Stop writing to that file (the file itself is left alone).
export async function forgetSaveTarget(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/save-target`, { method: 'DELETE' });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Show a saved file in Explorer / Finder. The server only accepts files inside
// the app's own working folder.
export async function revealInFolder(path) {
  const r = await fetch(`${API}/reveal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export async function browseFile() {
  const r = await fetch(`${API}/browse-file`, { method: 'POST' });
  if (!r.ok) throw new Error(`browse ${r.status}`);
  return r.json(); // { path }
}

// Add a brand-new region from a drawn outline. carve=true (default) makes any
// region the outline covers cede that ground, so the file stays a clean partition.
// `damage` is a designation tag: the server names the shape <tag>.<n> and never
// carves, because damage sits inside its host and the host stays whole.
// `exclude` names switched-off regions: they are left untouched and not asked about.
export async function addRegion(ds, fc, points,
  { name = null, carve = true, damage = null, overlap = null, ask = false, exclude = null } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/regions/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, points, name, carve, damage, overlap, ask, exclude }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  // ask=true with no `overlap` and something already on that ground comes back
  // as { needsOverlapChoice, overlaps, suggest } and changes NOTHING -- re-post
  // with overlap:'top'|'bottom'|'both' to actually add it.
  return r.json(); // { type, features, name, area, ceded, damage, inside }
}

// Build the hemisection outline from the regions themselves. apply=false previews.
export async function sectionOutline(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/regions/outline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// One SmartSheet cell per region — the chips for its multi-select Damage dropdown.
export async function damageCells(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/damage/cells`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { cells: [{region, done, tags, labels, values, text}], ... }
}

// --- the two per-sample YAMLs ---------------------------------------------------
// These live in the DATASET folder, which the rest of the app only ever reads, and
// they are shared between annotators. Hence: state first (what is there, and its
// exact path), preview second (a diff), save last, and creation is its own call
// that never happens by accident.

export async function notesState(ds) {
  const r = await fetch(`${API}/datasets/${ds}/notes`);
  if (!r.ok) throw new Error(`notes ${r.status}`);
  return r.json(); // { root, files: { notes, metadata } }
}

export async function notesPreview(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/notes/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export async function notesSave(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/notes/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { written: [...], skipped: [...] }
}

export async function notesCreate(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/notes/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// Who edits are attributed to. The account is read-only — a typed name on its own
// is unverifiable, which is the point of a chain of custody.
export async function getIdentity() {
  const r = await fetch(`${API}/identity`);
  if (!r.ok) throw new Error(`identity ${r.status}`);
  return r.json(); // { name, account }
}

export async function setIdentity(name) {
  const r = await fetch(`${API}/identity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!r.ok) throw new Error(`identity ${r.status}`);
  return r.json();
}

// The damage vocabulary and the spellings that resolve to it. Static, so it is
// fetched once — not per dataset.
export async function designations() {
  const r = await fetch(`${API}/damage/designations`);
  if (!r.ok) throw new Error(`designations ${r.status}`);
  return r.json(); // { designations: [{tag,label,drawn}], aliases, enclave }
}

// Turn the gap under a point into a NEW region, rather than dissolving it into
// the surrounding regions.
export async function fillGap(ds, fc, point, { name = null, tol = 40, exclude = null } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/regions/fill-gap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, point, name, tol, exclude }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, name, area, kind, gap }
}

// Throw the working copy away and reload the dataset's own GeoJSON. The working
// copy is snapshotted first, so this can be undone from versions/.
export async function restoreOriginal(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/restore-original`, { method: 'POST' });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, source, backup, count }
}

// Rotate/flip the whole dataset -- image AND regions together, for a slide that
// was imaged the wrong way up. Returns the re-oriented FeatureCollection plus the
// new canvas size, so the client can refit the view.
export async function setOrientation(ds, o, fc) {
  const r = await fetch(`${API}/datasets/${ds}/orientation`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...o, fc }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, _orientation, orientation, width, height }
}

// One TSV row per region for the tracking sheet, plus the damage-to-region
// assignment behind it so the user can check it before pasting. Read-only.
export async function smartsheetTsv(ds, body) {
  const r = await fetch(`${API}/datasets/${ds}/regions/smartsheet.tsv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { tsv, columns, shapes, unassigned, regions, designations }
}

// Every snapshot Save has written, newest first.
export async function listVersions(ds) {
  const r = await fetch(`${API}/datasets/${ds}/regions/versions`);
  if (!r.ok) throw new Error(`versions ${r.status}`);
  return r.json(); // { versions: [{path, name, bytes, saved}] }
}

// Check the regions for self-intersections, empties, missing names, overlaps.
// Read-only: nothing is modified.
export async function validateRegions(ds, fc, exclude = null) {
  const r = await fetch(`${API}/datasets/${ds}/regions/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, exclude }),
  });
  if (!r.ok) throw new Error(`validate ${r.status}: ${await r.text()}`);
  return r.json(); // { problems, counts, ok }
}

// Heal invalid/empty polygons. Geometry only — names are never touched.
export async function repairRegions(ds, fc) {
  const r = await fetch(`${API}/datasets/${ds}/regions/repair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc }),
  });
  if (!r.ok) throw new Error(`repair ${r.status}: ${await r.text()}`);
  return r.json(); // { type, features, fixed }
}

// Names carried by more than one feature. No action: { groups } (read-only).
// action 'rename' (PAL -> PAL.1) or 'merge' (one feature per name) returns the
// updated FC plus { changed }; nothing is written to disk.
export async function resolveDuplicates(ds, fc, action = null) {
  const r = await fetch(`${API}/datasets/${ds}/regions/duplicates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, action }),
  });
  if (!r.ok) throw new Error(`duplicates ${r.status}: ${await r.text()}`);
  return r.json();
}

// Thrown when export is blocked by geometry errors; carries the problem list.
export class GeometryError extends Error {
  constructor(payload) {
    super(payload.message || 'the regions have geometry errors');
    this.name = 'GeometryError';
    this.problems = payload.problems || [];
    this.counts = payload.counts || {};
  }
}

// Export as one merged .geojson or a .zip of separate per-region files; the
// response is a file the browser downloads. Broken geometry blocks the write
// unless `force` is set. `frame` is 'displayed' (the rotated/flipped coordinates
// on screen) or 'original' (everything rotated back to the as-imaged frame).
export async function exportRegions(ds, mode, fc, { force = false, frame = 'displayed' } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/regions/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, fc, force, frame }),
  });
  if (r.status === 422) {
    const text = await r.text();
    try {
      // FastAPI wraps our JSON payload in {"detail": "<json string>"}
      const detail = JSON.parse(text).detail;
      throw new GeometryError(typeof detail === 'string' ? JSON.parse(detail) : detail);
    } catch (e) {
      if (e instanceof GeometryError) throw e;
      throw new Error(`export 422: ${text}`);
    }
  }
  if (!r.ok) throw new Error(`export ${r.status}: ${await r.text()}`);
  const blob = await r.blob();
  const cd = r.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="([^"]+)"/);
  const name = m ? m[1] : (mode === 'separate' ? 'regions_separate.zip' : 'regions_merged.geojson');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  // Do NOT revoke synchronously. Chrome has consumed the blob by the time click()
  // returns; Safari starts the download asynchronously, so revoking on the next
  // line pulls the blob out from under it. Safari is also inconsistent about
  // honouring `download` on a blob: URL -- when it doesn't, it NAVIGATES to the
  // blob instead, which opens a tab. Hold the URL for a minute, then release it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return name;
}

// Locally reshape the shared border: only the sliver swept between this drag's
// starting arc (`dragStart`) and the dragged `points` changes hands.
export async function moveBorder(ds, fc, regionA, regionB, points, dragStart) {
  const r = await fetch(`${API}/datasets/${ds}/regions/move-border`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc, regionA, regionB, points, dragStart, orig: dragStart }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // updated FeatureCollection
}

export async function getGenes(ds) {
  const r = await fetch(`${API}/datasets/${ds}/genes`);
  if (!r.ok) throw new Error(`genes ${r.status}`);
  return r.json();
}

export async function geneContrast(ds, gene) {
  const r = await fetch(`${API}/datasets/${ds}/genes/contrast?gene=${encodeURIComponent(gene)}`);
  if (!r.ok) return null;
  return r.json();
}

// POST channel spec -> composited RGBA PNG -> ImageBitmap for a BitmapLayer.
// Regions x genes counts as an AnnData .h5ad (needs transcripts.zarr).
export async function exportAnnData(ds, fc) {
  const r = await fetch(`${API}/datasets/${ds}/regions/export-anndata`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fc }),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.blob();
}

export async function updateCheck() {
  const r = await fetch(`${API}/update-check`);
  if (!r.ok) throw new Error(`update-check ${r.status}`);
  return r.json(); // { current, latest?, headline?, url?, newer?, error? }
}

// The version running, and (Mac) the version now installed in its place --
// they differ when FiveAtlas.app was replaced while this one kept running.
export async function getVersion() {
  const r = await fetch(`${API}/version`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`version ${r.status}`);
  return r.json(); // { version, installed, canRestart }
}

// Switch to the FiveAtlas installed over this one (Mac). The answer comes back
// before this server exits; the new one opens its own tab a few seconds later.
// A refusal (not the Mac app) comes back as a 409 whose detail says what to do.
export async function restartApp() {
  const r = await fetch(`${API}/restart`, { method: 'POST' });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

// The background download of a newer FiveAtlas (selfupdate.py).
export async function updateStatus() {
  const r = await fetch(`${API}/update/status`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`update status ${r.status}`);
  return r.json(); // { state, version, error, progress, canApply, reason? }
}

// Switch to the downloaded version. Like restartApp, the answer comes back
// before this server exits and the new version opens its own tab.
export async function applyUpdate() {
  const r = await fetch(`${API}/update/apply`, { method: 'POST' });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json(); // { ok, version }
}

export async function compositeBitmap(ds, spec, { mode = 'glow', binUm = null, palette = null, signal } = {}) {
  const r = await fetch(`${API}/datasets/${ds}/genes/composite.png`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channels: spec, mode, binUm, palette }),
  });
  if (!r.ok) throw new Error(`composite ${r.status}`);
  const blob = await r.blob();
  return createImageBitmap(blob);
}

// ---- datasets / folder loading ----
export async function listDatasets() {
  const r = await fetch(`${API}/datasets`);
  if (!r.ok) throw new Error(`datasets ${r.status}`);
  return r.json();
}

export async function browseFolder() {
  const r = await fetch(`${API}/browse`, { method: 'POST' });
  if (!r.ok) throw new Error(`browse ${r.status}`);
  return r.json(); // { path }
}

export async function openDataset(path) {
  const r = await fetch(`${API}/datasets/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!r.ok) throw new Error(`open ${r.status}: ${await r.text()}`);
  return r.json(); // { id, label, sources, pixelSizeUm }
}

export async function getSources(ds) {
  const r = await fetch(`${API}/datasets/${ds}/sources`);
  if (!r.ok) throw new Error(`sources ${r.status}`);
  return r.json();
}

// ---- morphology_focus stains ----
export async function getStains(ds) {
  const r = await fetch(`${API}/datasets/${ds}/stains`);
  if (!r.ok) return null; // dataset may have no morphology_focus
  return r.json();
}

export async function stainCompositeBitmap(ds, spec) {
  const r = await fetch(`${API}/datasets/${ds}/stains/composite.png`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(spec),
  });
  if (r.status === 202) return 'preparing';
  if (!r.ok) throw new Error(`stains ${r.status}`);
  return createImageBitmap(await r.blob());
}

export async function stainContrast(ds, idx) {
  const r = await fetch(`${API}/datasets/${ds}/stains/contrast?idx=${idx}`);
  if (r.status === 202) return null; // still decoding
  if (!r.ok) throw new Error(`stain contrast ${r.status}`);
  return r.json();
}
