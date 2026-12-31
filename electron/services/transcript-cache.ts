/**
 * @file transcript-cache.ts
 * @brief Persistent disk cache for transcript entries and file metadata.
 * @author Iskandar Putra <www.iskandarputra.com>
 *
 * Saves indexed transcripts across restarts so startup drops from ~15s to <50ms.
 * Degrades gracefully on corruption or missing files.
 */

import fs from 'fs';
import path from 'path';
import type { CompactMarker, LimitsMarker, UsageEntry } from '../../shared/types';

const fsp = fs.promises;
export const CACHE_VERSION = 3; // 3: entries carry fileOps
/**
 * Older layouts still worth OPENING from while a full re-index runs behind
 * them. A version bump otherwise costs the user a blank scan screen for the
 * length of a full index (tens of seconds on a large history) on the first
 * launch after an update. Only list versions whose entries the renderer can
 * still draw; the watcher replaces them once the fresh index lands.
 */
export const LEGACY_CACHE_VERSIONS: readonly number[] = [2];

/**
 * The file this build's index lives in, named for its version.
 *
 * Every ccmon build reads and writes the userData dir of the same app name,
 * and a build that cannot read an index throws it away and writes its own
 * over it, rebuilt from the transcripts still on disk. With ONE shared file,
 * opening an older build once (the installed release next to a newer one)
 * overwrote the newer index — and with it every session whose transcript
 * Claude Code had since deleted. A versioned name means no older build can
 * touch this file: they only ever find, and clobber, the shared one.
 */
export const cacheFileName = (version = CACHE_VERSION): string =>
  `transcript-index.v${version}.json`;

/**
 * Files an index may have been left in by earlier builds, newest first. Read
 * once, when this build's own file does not exist yet, and never written.
 */
export const LEGACY_CACHE_FILES: readonly string[] = ['transcript-index.json'];

export interface CachedFileMeta {
  mtimeMs: number;
  size: number;
}

export interface ToolResultSummary {
  source: string;
  day: string;
  count: number;
  chars: number;
}

export interface CachedIndex {
  version: number;
  savedAt: number;
  files: Record<string, CachedFileMeta>;
  entries: UsageEntry[];
  compactions: CompactMarker[];
  toolResults: ToolResultSummary[];
  limits: LimitsMarker[];
  resetTs: number | null;
}

export async function loadTranscriptCache(cachePath: string): Promise<CachedIndex | null> {
  try {
    const raw = await fsp.readFile(cachePath, 'utf8');
    const data = JSON.parse(raw) as CachedIndex;
    const known = data.version === CACHE_VERSION || LEGACY_CACHE_VERSIONS.includes(data.version);
    if (!known || !Array.isArray(data.entries) || !data.files) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function saveTranscriptCache(
  cachePath: string,
  data: Omit<CachedIndex, 'version' | 'savedAt'>,
): Promise<void> {
  try {
    const dir = path.dirname(cachePath);
    await fsp.mkdir(dir, { recursive: true });
    const payload: CachedIndex = {
      version: CACHE_VERSION,
      savedAt: Date.now(),
      ...data,
    };
    const tmp = `${cachePath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(payload), 'utf8');
    await fsp.rename(tmp, cachePath);
  } catch (err) {
    // Non-fatal if cache write fails (e.g. disk full / read-only dir)
    console.error('[ccmon] failed to persist transcript cache:', err);
  }
}
