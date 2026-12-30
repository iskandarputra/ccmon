/**
 * @file knowledge.test.ts
 * @brief File activity, folder areas and change coupling from tool calls.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import { describe, expect, it } from 'vitest';
import { KnowledgeBuilder, MAX_CHANGESET, areaOf, normPath, relativeTo } from '../knowledge';
import { fileTouch } from '../parser';
import { unionFiles } from '../watcher';
import type { UsageEntry } from '../../../shared/types';

const ROOT = '/home/u/repo';
let t = 1_000;
const turn = (session: string, files: Array<[string, 'r' | 'e' | 'w']>) => ({
  sessionId: session,
  ts: (t += 1000),
  files: files.map(([f]) => (f.startsWith('/') ? f : `${ROOT}/${f}`)),
  fileOps: files.map(([, op]) => op).join(''),
});

describe('fileTouch', () => {
  it('skips directory searches, which name a folder rather than a file', () => {
    expect(fileTouch('Glob', { pattern: '**/*.ts', path: ROOT })).toBeNull();
    expect(fileTouch('Grep', { pattern: 'x', path: ROOT })).toBeNull();
    expect(fileTouch('LS', { path: ROOT })).toBeNull();
  });

  it('tells reads, edits and whole writes apart', () => {
    expect(fileTouch('Read', { file_path: '/a.ts' })).toEqual({ path: '/a.ts', op: 'r' });
    expect(fileTouch('Edit', { file_path: '/a.ts' })?.op).toBe('e');
    expect(fileTouch('MultiEdit', { file_path: '/a.ts' })?.op).toBe('e');
    expect(fileTouch('NotebookEdit', { notebook_path: '/n.ipynb' })).toEqual({
      path: '/n.ipynb',
      op: 'e',
    });
    expect(fileTouch('Write', { file_path: '/a.ts' })?.op).toBe('w');
  });

  it('ignores calls that name no file', () => {
    expect(fileTouch('Bash', { command: 'ls' })).toBeNull();
    expect(fileTouch('Read', { file_path: '  ' })).toBeNull();
  });
});

describe('paths', () => {
  it('makes paths relative to the project and rejects ones outside it', () => {
    expect(relativeTo(ROOT, `${ROOT}/src/a.ts`)).toBe('src/a.ts');
    expect(relativeTo(ROOT, '/tmp/scratch.txt')).toBeNull();
    // a sibling that merely shares the prefix is NOT inside
    expect(relativeTo(ROOT, '/home/u/repo-old/a.ts')).toBeNull();
    expect(relativeTo(ROOT, 'src/a.ts')).toBe('src/a.ts');
    expect(relativeTo('C:\\Code\\Repo', 'c:\\code\\repo\\src\\a.ts')).toBe('src/a.ts');
  });

  it('groups by the first two folder levels of the repo, not by guessed purpose', () => {
    expect(areaOf('src/views/A.tsx')).toBe('src/views');
    expect(areaOf('src/components/cards/B.tsx')).toBe('src/components');
    expect(areaOf('docs/spec.md')).toBe('docs');
    expect(areaOf('package.json')).toBe('(root)');
  });

  it('normalises separators', () => {
    expect(normPath('C:\\a\\b\\')).toBe('C:/a/b');
    expect(normPath('/a/./b//c')).toBe('/a/b/c');
  });
});

describe('KnowledgeBuilder', () => {
  it('ranks by sessions that changed a file, not by how often it was read', () => {
    const k = new KnowledgeBuilder();
    for (let i = 0; i < 9; i++) k.add(turn(`s${i}`, [['README.md', 'r']]), 1, ROOT);
    k.add(turn('s1', [['src/a.ts', 'e']]), 1, ROOT);
    k.add(turn('s2', [['src/a.ts', 'e']]), 1, ROOT);
    const out = k.build();
    expect(out.files[0].path).toBe('src/a.ts');
    expect(out.files[0].editSessions).toBe(2);
    expect(out.files[1]).toMatchObject({ path: 'README.md', reads: 9, edits: 0 });
  });

  it('counts files outside the root without picturing them', () => {
    const k = new KnowledgeBuilder();
    k.add(
      turn('s1', [
        ['/tmp/x.log', 'r'],
        ['src/a.ts', 'e'],
      ]),
      2,
      ROOT,
    );
    const out = k.build();
    expect(out.files.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(out.totals.outsideFiles).toBe(1);
    // the turn's cost is split over BOTH files it named
    expect(out.files[0].cost).toBe(1);
  });

  it('couples files changed in the same sessions, with code-maat degree', () => {
    const k = new KnowledgeBuilder();
    // a and b change together in 3 sessions; a also changes alone once
    for (const s of ['s1', 's2', 's3']) {
      k.add(
        turn(s, [
          ['src/a.ts', 'e'],
          ['src/b.ts', 'e'],
        ]),
        1,
        ROOT,
      );
    }
    k.add(turn('s4', [['src/a.ts', 'e']]), 1, ROOT);
    // c changes with a only once — below the shared threshold
    k.add(turn('s4', [['src/c.ts', 'e']]), 1, ROOT);
    const out = k.build();
    expect(out.coupling).toHaveLength(1);
    const c = out.coupling[0];
    expect([c.a, c.b].sort()).toEqual([`${ROOT}/src/a.ts`, `${ROOT}/src/b.ts`]);
    expect(c.shared).toBe(3);
    // shared 3 / average(4, 3) = 85.7%
    expect(c.degree).toBe(86);
  });

  it('reads alone never couple files', () => {
    const k = new KnowledgeBuilder();
    for (const s of ['s1', 's2', 's3']) {
      k.add(
        turn(s, [
          ['src/a.ts', 'r'],
          ['src/b.ts', 'r'],
        ]),
        1,
        ROOT,
      );
    }
    expect(k.build().coupling).toEqual([]);
  });

  it('leaves sweeping sessions out of coupling', () => {
    const k = new KnowledgeBuilder();
    const many = Array.from(
      { length: MAX_CHANGESET + 1 },
      (_, i) => [`src/f${i}.ts`, 'e'] as [string, 'e'],
    );
    for (const s of ['s1', 's2', 's3']) k.add(turn(s, many), 1, ROOT);
    const out = k.build();
    expect(out.coupling).toEqual([]);
    expect(out.totals.changedFiles).toBe(MAX_CHANGESET + 1);
  });

  it('sums areas over every file, not just the listed ones', () => {
    const k = new KnowledgeBuilder();
    for (let i = 0; i < 80; i++) k.add(turn('s1', [[`src/views/v${i}.tsx`, 'e']]), 1, ROOT);
    k.add(turn('s1', [['docs/a.md', 'r']]), 1, ROOT);
    const out = k.build();
    expect(out.files.length).toBeLessThan(81);
    expect(out.areas[0]).toMatchObject({ area: 'src/views', files: 80, edits: 80, share: 100 });
    expect(out.areas[1]).toMatchObject({ area: 'docs', reads: 1, changedFiles: 0 });
  });

  it('labels paths with the project folder in the all-projects scope', () => {
    const k = new KnowledgeBuilder(true);
    k.add(turn('s1', [['src/a.ts', 'e']]), 1, ROOT);
    const f = k.build().files[0];
    expect(f.path).toBe('repo/src/a.ts');
    expect(f.area).toBe('repo/src');
  });
});

describe('unionFiles', () => {
  const entry = (files: string[], ops: string) =>
    ({ files, fileOps: ops }) as unknown as UsageEntry;

  it('keeps tool calls from every streamed chunk of one message', () => {
    const stored = entry(['/a.ts'], 'r');
    expect(unionFiles(stored, entry(['/b.ts'], 'e'))).toBe(true);
    expect(stored.files).toEqual(['/a.ts', '/b.ts']);
    expect(stored.fileOps).toBe('re');
  });

  it('does not double a repeated chunk', () => {
    const stored = entry(['/a.ts'], 'r');
    expect(unionFiles(stored, entry(['/a.ts'], 'r'))).toBe(false);
    expect(stored.files).toEqual(['/a.ts']);
  });

  it('treats a missing op string as reads', () => {
    const stored = { files: ['/a.ts'] } as unknown as UsageEntry;
    unionFiles(stored, entry(['/a.ts'], 'e'));
    expect(stored.fileOps).toBe('re');
  });
});
