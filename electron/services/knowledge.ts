/**
 * @file knowledge.ts
 * @brief Per-file agent activity, folder areas and change coupling from tool calls.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Everything here is MEASURED from the transcript, never guessed from a file
 * name. The model borrows two ideas from version-control forensics (Adam
 * Tornhill's code-maat / CodeScene), with an agent SESSION standing in for a
 * commit:
 *
 * - **Change frequency** — a file's `editSessions`, the number of sessions
 *   that changed it. That, not raw touches, is what makes a hotspot: a file
 *   read in every session but never changed is context, not churn.
 * - **Change coupling** — two files edited in the same session share a
 *   change. `degree = shared / average(editSessions) × 100`, code-maat's own
 *   formula. Sessions that changed more than `MAX_CHANGESET` files are left
 *   out of coupling (a sweeping rename couples everything to everything),
 *   which is code-maat's `max-changeset-size` default.
 *
 * What it replaced: a keyword classifier that sorted paths into fifteen
 * "architecture layers" (`.ts` with no other match became "Core Systems"), a
 * graph whose edges ran from a fake root to fake layer hubs, and folder
 * "modules" taken from the first two segments of an ABSOLUTE path, so every
 * module was `home/<user>`. Paths are project-relative here, and files
 * outside the project root are counted but kept out of the picture.
 *
 * Dollar figures are ATTRIBUTED, not metered: a turn's cost is split evenly
 * across the files its tool calls named. A turn that touched no file adds
 * nothing, so these figures sum to less than the project's spend.
 */

import type { AreaActivity, CoChange, FileActivity, KnowledgeData } from '../../shared/types';

/** Sessions that changed more files than this are left out of coupling. */
export const MAX_CHANGESET = 30;
/** A pair must have changed together in at least this many sessions. */
export const MIN_SHARED = 2;
/** …and at least this often relative to how often each changes (percent). */
export const MIN_DEGREE = 30;

const FILE_LIMIT = 60;
const COUPLING_LIMIT = 80;

interface FileAcc {
  id: string;
  path: string;
  project: string;
  area: string;
  reads: number;
  edits: number;
  writes: number;
  sessions: Set<string>;
  editSessions: Set<string>;
  cost: number;
  lastTs: number;
  lastEditTs: number | null;
}

/** Forward slashes, no trailing slash, no `./` segments. */
export function normPath(p: string): string {
  const s = p
    .replace(/\\/g, '/')
    .replace(/\/\.(?=\/)/g, '')
    .replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

const isAbsolute = (p: string) => p.startsWith('/') || /^[a-zA-Z]:\//.test(p);

/**
 * Where a touched path sits relative to its project: the relative path when it
 * is inside the root, or null when it lies outside (a temp file, another repo,
 * a config dir). A relative path is taken as already inside.
 */
export function relativeTo(root: string, file: string): string | null {
  const f = normPath(file);
  if (!isAbsolute(f)) return f.replace(/^\.\//, '');
  const r = normPath(root);
  // Windows paths compare case-insensitively; POSIX ones must not
  const win = /^[a-zA-Z]:\//.test(r);
  const fc = win ? f.toLowerCase() : f;
  const rc = win ? r.toLowerCase() : r;
  if (fc.startsWith(rc + '/')) return f.slice(r.length + 1);
  return null;
}

/**
 * The folder group a project-relative path falls in: its first two directory
 * levels (`src/views`, `electron/services`, `packages/api`), or the single
 * top folder when that is all there is. Root-level files share `(root)`.
 * Taken from the repo's own structure — the old classifier guessed purpose
 * from words in the path, and guessed wrong more often than not.
 */
export function areaOf(rel: string): string {
  const dirs = rel.split('/').slice(0, -1);
  if (!dirs.length) return '(root)';
  return dirs.slice(0, 2).join('/');
}

const baseName = (p: string) => normPath(p).split('/').filter(Boolean).pop() || p;

/**
 * Accumulates file activity for one scope (a project, or everything). Feed it
 * every entry with `add`, then call `build` once.
 *
 * `prefixProject` labels paths and areas with the project's folder name, for
 * the all-projects scope where `src/main.ts` alone would be ambiguous.
 */
export class KnowledgeBuilder {
  private files = new Map<string, FileAcc>();
  /** `${project}\0${session}` → ids of files that session changed */
  private changesets = new Map<string, Set<string>>();
  private sessions = new Set<string>();
  private outside = new Set<string>();
  private outsideTouches = 0;
  private turnsWithFiles = 0;

  constructor(private readonly prefixProject = false) {}

  /** `project` is the resolved root the entry is grouped under. */
  add(
    e: { files?: string[]; fileOps?: string; sessionId: string; ts: number },
    cost: number,
    project: string,
  ): void {
    const files = e.files;
    if (!files?.length) return;
    this.turnsWithFiles += 1;
    const share = cost / files.length;
    for (let i = 0; i < files.length; i++) {
      const op = e.fileOps?.[i] ?? 'r';
      const rel = relativeTo(project, files[i]);
      if (rel == null || rel === '') {
        this.outside.add(normPath(files[i]));
        this.outsideTouches += 1;
        continue;
      }
      const id = `${normPath(project)}/${rel}`;
      let f = this.files.get(id);
      if (!f) {
        const label = this.prefixProject ? `${baseName(project)}/` : '';
        f = {
          id,
          path: label + rel,
          project: project,
          area: label + areaOf(rel),
          reads: 0,
          edits: 0,
          writes: 0,
          sessions: new Set(),
          editSessions: new Set(),
          cost: 0,
          lastTs: 0,
          lastEditTs: null,
        };
        this.files.set(id, f);
      }
      f.cost += share;
      f.sessions.add(e.sessionId);
      if (e.ts > f.lastTs) f.lastTs = e.ts;
      this.sessions.add(e.sessionId);
      if (op === 'r') {
        f.reads += 1;
        continue;
      }
      f.edits += 1;
      if (op === 'w') f.writes += 1;
      f.editSessions.add(e.sessionId);
      if (f.lastEditTs == null || e.ts > f.lastEditTs) f.lastEditTs = e.ts;
      const csKey = `${project}\0${e.sessionId}`;
      let cs = this.changesets.get(csKey);
      if (!cs) this.changesets.set(csKey, (cs = new Set()));
      cs.add(id);
    }
  }

  build(): KnowledgeData {
    const all = [...this.files.values()];

    // ---- change coupling (code-maat's method, session = commit) -----------
    const pairs = new Map<string, number>();
    for (const cs of this.changesets.values()) {
      if (cs.size < 2 || cs.size > MAX_CHANGESET) continue;
      const ids = [...cs].sort();
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const k = `${ids[i]}\0${ids[j]}`;
          pairs.set(k, (pairs.get(k) || 0) + 1);
        }
      }
    }
    const coupling: CoChange[] = [];
    for (const [k, shared] of pairs) {
      if (shared < MIN_SHARED) continue;
      const [a, b] = k.split('\0');
      const fa = this.files.get(a);
      const fb = this.files.get(b);
      if (!fa || !fb) continue;
      const avg = (fa.editSessions.size + fb.editSessions.size) / 2;
      const degree = avg > 0 ? Math.min(100, (shared / avg) * 100) : 0;
      if (degree < MIN_DEGREE) continue;
      coupling.push({ a, b, shared, degree: Math.round(degree) });
    }
    coupling.sort((x, y) => y.shared - x.shared || y.degree - x.degree);
    const topCoupling = coupling.slice(0, COUPLING_LIMIT);

    // ---- files: change frequency first, reads only break ties -------------
    const ranked = all.sort(
      (x, y) =>
        y.editSessions.size - x.editSessions.size ||
        y.edits - x.edits ||
        y.reads - x.reads ||
        y.cost - x.cost,
    );
    // keep every file the coupling list names, so no edge points at nothing
    const keep = new Set(ranked.slice(0, FILE_LIMIT).map((f) => f.id));
    for (const c of topCoupling) keep.add(c.a).add(c.b);
    const files: FileActivity[] = ranked
      .filter((f) => keep.has(f.id))
      .map((f) => ({
        id: f.id,
        path: f.path,
        project: f.project,
        area: f.area,
        reads: f.reads,
        edits: f.edits,
        writes: f.writes,
        sessions: f.sessions.size,
        editSessions: f.editSessions.size,
        cost: f.cost,
        lastTs: f.lastTs,
        lastEditTs: f.lastEditTs,
      }));

    // ---- areas: over EVERY file, not just the top ones --------------------
    const areaMap = new Map<string, AreaActivity & { sess: Set<string> }>();
    let totalEdits = 0;
    let totalReads = 0;
    let totalCost = 0;
    for (const f of all) {
      totalEdits += f.edits;
      totalReads += f.reads;
      totalCost += f.cost;
      let a = areaMap.get(f.area);
      if (!a) {
        areaMap.set(
          f.area,
          (a = {
            area: f.area,
            files: 0,
            changedFiles: 0,
            reads: 0,
            edits: 0,
            editSessions: 0,
            cost: 0,
            share: 0,
            sess: new Set(),
          }),
        );
      }
      a.files += 1;
      if (f.edits > 0) a.changedFiles += 1;
      a.reads += f.reads;
      a.edits += f.edits;
      a.cost += f.cost;
      for (const s of f.editSessions) a.sess.add(s);
    }
    const areas: AreaActivity[] = [...areaMap.values()]
      .map(({ sess, ...a }) => ({
        ...a,
        editSessions: sess.size,
        share: totalEdits > 0 ? (a.edits / totalEdits) * 100 : 0,
      }))
      .sort((x, y) => y.edits - x.edits || y.reads - x.reads);

    let editSessionCount = 0;
    for (const cs of this.changesets.values()) if (cs.size) editSessionCount += 1;

    return {
      files,
      areas,
      coupling: topCoupling,
      totals: {
        files: all.length,
        changedFiles: all.filter((f) => f.edits > 0).length,
        reads: totalReads,
        edits: totalEdits,
        sessions: this.sessions.size,
        editSessions: editSessionCount,
        couplingPairs: coupling.length,
        outsideFiles: this.outside.size,
        outsideTouches: this.outsideTouches,
        turnsWithFiles: this.turnsWithFiles,
        cost: totalCost,
      },
      method: { minShared: MIN_SHARED, minDegree: MIN_DEGREE, maxChangeset: MAX_CHANGESET },
    };
  }
}
