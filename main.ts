// HARD! HARD! — entrypoint for the make.fun curling entry.
//
// What this file does, in order:
//   1. Stage the playable build: copy the sibling game/ tree and the
//      screenshots/ stills into the output directory the grader reads
//      (/output in the container, MAKEFUN_OUTPUT_DIR when running locally).
//   2. Sanity-check the stills before handing anything over: the folder has
//      to exist and hold at least one image, first by name being the cover.
//   3. Ask the vendored make.fun library to fold the staged tree into
//      dossier.json under the scorer's caps, and print a one-line summary.
//   4. If the library refuses the entry, walk the staged tree ourselves and
//      list every problem we can find (not just the first one it hit),
//      then exit non-zero so a local run fails loudly.
//
// The game itself is plain static files under game/ (index.html plus its
// ES modules, no network, no build step). This file never touches game
// logic; it only packages what is already on disk.
//
// Local run:
//   rm -rf /tmp/hh-out && MAKEFUN_OUTPUT_DIR=/tmp/hh-out node main.ts

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  buildDossier,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// Directory this file lives in; game/ and screenshots/ sit beside it.
const repoDir = fileURLToPath(new URL('.', import.meta.url));

// The scorer's caps, spelled as arithmetic so the magnitudes read clearly:
// 160 KiB of dossier text, at most 4 stills of 256 KiB each, and a game tree
// of at most 993 entries / 48 MiB total / 1000-byte paths. The 993 leaves
// room inside the grader's 1000-entry output cap for screenshots/ itself,
// its four images, and dossier.json.
const ENTRY_CAPS: DossierCaps = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

interface StagedEntry {
  outputDir: string;
  screenshotNames: string[];
}

/** Where the grader (or a local stand-in) expects the hand-in. */
function outputDirectory(): string {
  const override = process.env.MAKEFUN_OUTPUT_DIR;
  return override !== undefined && override !== '' ? override : '/output';
}

/**
 * Names of the stills that will be handed in, in cover-first order.
 * Hidden dotfiles are ignored, matching how the dossier reads the folder.
 * Returns an empty list when screenshots/ is absent entirely.
 */
function screenshotNamesIn(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Copy game/ and screenshots/ from beside this file into the output
 * directory. A missing screenshots/ still produces an (empty) output
 * screenshots/ so the dossier step can refuse it with a proper report
 * instead of this staging step crashing first.
 */
function stageEntry(outputDir: string): StagedEntry {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.cpSync(path.join(repoDir, 'game'), path.join(outputDir, 'game'), { recursive: true });

  const shotsSource = path.join(repoDir, 'screenshots');
  const shotsTarget = path.join(outputDir, 'screenshots');
  fs.mkdirSync(shotsTarget, { recursive: true });
  if (fs.existsSync(shotsSource)) {
    fs.cpSync(shotsSource, shotsTarget, { recursive: true });
  }

  return { outputDir, screenshotNames: screenshotNamesIn(shotsTarget) };
}

/**
 * Pre-flight check on the stills, purely diagnostic: warn early when the
 * cover shot is missing so the refusal report below is no surprise. The
 * authoritative verdict still comes from buildDossier.
 */
function warnIfStillsLookWrong(names: string[]): void {
  if (names.length === 0) {
    console.error('HARD! HARD!: warning — no screenshots staged; the dossier will refuse this entry.');
  } else if (names.length > (ENTRY_CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES)) {
    console.error(
      `HARD! HARD!: warning — ${names.length} screenshots staged, over the cap of ${ENTRY_CAPS.screenshots?.max}.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Refusal diagnostics.
//
// buildDossier stops at the first thing it refuses. For a local run that is
// painful — fix one cap, rerun, hit the next — so when it refuses we walk
// the staged tree ourselves and report every violation we can measure:
// tree size/count/path length, a missing or oversized index.html, links or
// special files, and each screenshot's name, size, and PNG/JPEG magic.
// Only directory listings, stat data, and the first 8 bytes of each still
// are read; nothing here can change the verdict, it only explains it.
// ---------------------------------------------------------------------------

const fmt = (value: number): string => value.toLocaleString('en-US');

interface TreeMeasure {
  entries: number;
  fileBytes: number;
  problems: string[];
}

/** Walk output/game once, measuring it against the caps as we go. */
function measureGameTree(outputDir: string): TreeMeasure {
  const problems: string[] = [];
  const gameDir = path.join(outputDir, 'game');
  const maxEntries = ENTRY_CAPS.game_max_files ?? Number.POSITIVE_INFINITY;
  const maxBytes = ENTRY_CAPS.game_max_bytes ?? Number.POSITIVE_INFINITY;
  const maxPathBytes = ENTRY_CAPS.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;

  let rootStat: fs.Stats | null = null;
  try {
    rootStat = fs.lstatSync(gameDir);
  } catch {
    rootStat = null;
  }
  if (rootStat === null || !rootStat.isDirectory()) {
    problems.push('game/ is missing or is not a directory (expected static files, index.html at its root)');
    return { entries: 0, fileBytes: 0, problems };
  }

  let entries = 0;
  let fileBytes = 0;
  let indexBytes: number | null = null;
  let indexIsDirectory = false;
  const longPaths: string[] = [];
  const biggest: { rel: string; bytes: number }[] = [];
  const perTopLevel = new Map<string, number>();

  const pending: string[] = [''];
  while (pending.length > 0) {
    const rel = pending.pop() as string;
    const abs = rel === '' ? gameDir : path.join(gameDir, rel);
    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      problems.push(`game/${rel === '' ? '' : `${rel}/`} cannot be read`);
      continue;
    }
    for (const child of children) {
      const childRel = rel === '' ? child.name : `${rel}/${child.name}`;
      entries += 1;
      if (rel !== '') {
        const top = childRel.split('/')[0] as string;
        perTopLevel.set(top, (perTopLevel.get(top) ?? 0) + 1);
      }
      const pathBytes = Buffer.byteLength(childRel, 'utf8');
      if (pathBytes > maxPathBytes) {
        longPaths.push(`game/${childRel}: path is ${fmt(pathBytes)} bytes (max ${fmt(maxPathBytes)})`);
      }
      const stat = fs.lstatSync(path.join(gameDir, childRel));
      if (stat.isDirectory()) {
        if (childRel === 'index.html') indexIsDirectory = true;
        pending.push(childRel);
      } else if (stat.isFile()) {
        fileBytes += stat.size;
        biggest.push({ rel: childRel, bytes: stat.size });
        if (childRel === 'index.html') indexBytes = stat.size;
      } else {
        problems.push(`game/${childRel}: symbolic link or special file (only plain files and directories allowed)`);
      }
    }
  }

  problems.push(...longPaths.slice(0, 5));
  if (longPaths.length > 5) {
    problems.push(`…and ${fmt(longPaths.length - 5)} more game/ paths over ${fmt(maxPathBytes)} bytes`);
  }
  if (entries > maxEntries) {
    const crowded = [...perTopLevel.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([top, count]) => `game/${top}/ (${fmt(count)})`)
      .join(', ');
    problems.push(
      `game/ holds ${fmt(entries)} files and directories (max ${fmt(maxEntries)})` +
        (crowded !== '' ? `; most of them under ${crowded}` : ''),
    );
  }
  if (fileBytes > maxBytes) {
    const largest = biggest
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((f) => `game/${f.rel} (${fmt(f.bytes)} bytes)`)
      .join(', ');
    problems.push(`game/ files total ${fmt(fileBytes)} bytes (max ${fmt(maxBytes)}); largest: ${largest}`);
  }
  if (indexIsDirectory) {
    problems.push('game/index.html is a directory, not the page');
  } else if (indexBytes === null) {
    problems.push('game/index.html is missing (the page a browser opens, at the root of game/)');
  } else if (indexBytes > INDEX_HTML_MAX_BYTES) {
    problems.push(`game/index.html is ${fmt(indexBytes)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`);
  }

  return { entries, fileBytes, problems };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const STILL_NAME_RULE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** True when the file at `abs` starts with the given magic bytes. */
function startsWithMagic(abs: string, magic: number[]): boolean {
  const head = Buffer.alloc(magic.length);
  const fd = fs.openSync(abs, 'r');
  try {
    const read = fs.readSync(fd, head, 0, magic.length, 0);
    return read === magic.length && magic.every((byte, i) => head[i] === byte);
  } finally {
    fs.closeSync(fd);
  }
}

/** Every screenshot problem measurable from names, sizes, and magic bytes. */
function screenshotProblems(outputDir: string): string[] {
  const problems: string[] = [];
  const shotsDir = path.join(outputDir, 'screenshots');
  const maxShots = Math.min(ENTRY_CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(ENTRY_CAPS.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);

  let stat: fs.Stats | null = null;
  try {
    stat = fs.lstatSync(shotsDir);
  } catch {
    stat = null;
  }
  if (stat === null || !stat.isDirectory()) {
    problems.push('screenshots/ is missing or is not a directory (it holds the PNG/JPEG stills, first by name the cover)');
    return problems;
  }

  const names = screenshotNamesIn(shotsDir);
  if (names.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
  if (names.length > maxShots) {
    problems.push(`screenshots/ holds ${fmt(names.length)} files (max ${fmt(maxShots)}): ${names.join(', ')}`);
  }
  for (const name of names) {
    const abs = path.join(shotsDir, name);
    if (!STILL_NAME_RULE.test(name)) {
      problems.push(`screenshots/${name}: names are letters, digits and . _ -, 1–128 characters, not starting with . or -`);
    }
    const bytes = fs.lstatSync(abs).size;
    if (bytes > maxShotBytes) {
      problems.push(`screenshots/${name} is ${fmt(bytes)} bytes (max ${fmt(maxShotBytes)})`);
    }
    if (!startsWithMagic(abs, PNG_SIGNATURE) && !startsWithMagic(abs, JPEG_SIGNATURE)) {
      problems.push(`screenshots/${name} is neither PNG nor JPEG (screenshots/ holds images only)`);
    }
  }
  return problems;
}

/** Print every refusal we can find, plus the library's own first refusal. */
function reportRefusal(outputDir: string, err: Error): void {
  let problems: string[] = [];
  try {
    problems = [...measureGameTree(outputDir).problems, ...screenshotProblems(outputDir)];
  } catch {
    // A file vanished mid-walk; the library's message below still names a cause.
    problems = [];
  }
  if (problems.length === 0) {
    console.error(`HARD! HARD!: no dossier.json written — ${err.message}`);
    return;
  }
  const noun = problems.length === 1 ? '1 reason' : `${problems.length} reasons`;
  console.error(`HARD! HARD!: no dossier.json written — entry refused (${noun}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(`(buildDossier stopped at the first it met: ${err.message})`);
}

// ---------------------------------------------------------------------------
// Main: stage, check the stills, build the dossier, summarise.
// ---------------------------------------------------------------------------

function main(): void {
  const staged = stageEntry(outputDirectory());
  warnIfStillsLookWrong(staged.screenshotNames);

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(staged.outputDir, ENTRY_CAPS);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    reportRefusal(staged.outputDir, err);
    process.exitCode = 1;
    return;
  }

  fs.writeFileSync(path.join(staged.outputDir, 'dossier.json'), dossier);

  const tree = measureGameTree(staged.outputDir);
  const cover = staged.screenshotNames[0] ?? '(none)';
  console.log(
    `HARD! HARD!: staged game/ (${fmt(tree.entries)} entries, ${fmt(tree.fileBytes)} bytes) + ` +
      `${staged.screenshotNames.length} screenshots (cover: ${cover}) -> ` +
      `${staged.outputDir}/dossier.json (${fmt(dossier.length)} bytes)`,
  );
}

main();
