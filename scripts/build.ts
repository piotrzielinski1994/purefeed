import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { build as esbuild } from 'esbuild';
import { PLATFORM_MATCHES } from '../src/shared/hosts.ts';
import { encodePng } from './lib/png.ts';
import { createZip } from './lib/zip.ts';

type Target = 'chrome' | 'firefox';
type Entry = { in: string; out: string };
type TargetConfig = { esbuildTarget: string };
type ManifestPart = { permissions?: string[]; content_scripts?: Array<Record<string, unknown>>; [key: string]: unknown };
type Rgba = [number, number, number, number];

export type BuildResult = { chromeDir: string; firefoxDir: string; chromeZip: string; firefoxZip: string };

const ROOT = join(import.meta.dirname, '..');
const ICON_SIZES = [16, 32, 48, 128];
const ICON_BACKGROUND: Rgba = [32, 96, 160, 255];
const ICON_BAR: Rgba = [255, 255, 255, 255];
const ICON_BAR_FADED: Rgba = [255, 255, 255, 90];
const TRANSPARENT: Rgba = [0, 0, 0, 0];
const ICON_CORNER_RADIUS = 0.2;
const ICON_BARS = [
  { top: 0.24, bottom: 0.36, color: ICON_BAR },
  { top: 0.44, bottom: 0.56, color: ICON_BAR_FADED },
  { top: 0.64, bottom: 0.76, color: ICON_BAR },
];
const ICON_BAR_LEFT = 0.2;
const ICON_BAR_RIGHT = 0.8;

const ENTRIES: Entry[] = [
  { in: 'src/content/main.ts', out: 'content' },
  { in: 'src/background/main.ts', out: 'background' },
];
const STATIC_FILES = ['src/content/content.css', 'src/popup/popup.html'];
const TAILWIND_CLI = join(ROOT, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
const POPUP: Entry = { in: 'src/popup/popup.tsx', out: 'popup' };
const POPUP_CSS = 'src/popup/popup.css';
const TARGETS: Record<Target, TargetConfig> = {
  chrome: { esbuildTarget: 'chrome120' },
  firefox: { esbuildTarget: 'firefox128' },
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

function manifestFor(target: Target, version: string): ManifestPart {
  const base = readJson<ManifestPart>('src/manifest/base.json');
  const part = readJson<ManifestPart>(`src/manifest/${target}.json`);
  return {
    ...base,
    version,
    ...part,
    permissions: [...(base.permissions ?? []), ...(part.permissions ?? [])],
    host_permissions: PLATFORM_MATCHES,
    content_scripts: (base.content_scripts ?? []).map((script) => ({ matches: PLATFORM_MATCHES, ...script })),
  };
}

function iconPixel(x: number, y: number, size: number): Rgba {
  const u = (x + 0.5) / size;
  const v = (y + 0.5) / size;
  const dx = Math.max(ICON_CORNER_RADIUS - u, u - (1 - ICON_CORNER_RADIUS), 0);
  const dy = Math.max(ICON_CORNER_RADIUS - v, v - (1 - ICON_CORNER_RADIUS), 0);
  if (Math.hypot(dx, dy) > ICON_CORNER_RADIUS) {
    return TRANSPARENT;
  }
  const bar = ICON_BARS.find((b) => v >= b.top && v <= b.bottom && u >= ICON_BAR_LEFT && u <= ICON_BAR_RIGHT);
  return bar?.color ?? ICON_BACKGROUND;
}

function writeIcons(dir: string): void {
  mkdirSync(join(dir, 'icons'));
  ICON_SIZES.forEach((size) => {
    const pixels = Array.from({ length: size * size }, (_, i) => iconPixel(i % size, Math.floor(i / size), size));
    const data = Uint8Array.from(pixels.flat());
    writeFileSync(join(dir, 'icons', `icon-${size}.png`), encodePng({ width: size, height: size, channels: 4, data }));
  });
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

async function buildTarget(target: Target, outDir: string, version: string): Promise<{ dir: string; zip: string }> {
  const config = TARGETS[target];
  const dir = join(outDir, target);
  const zip = join(outDir, `purefeed-${target}-${version}.zip`);
  rmSync(dir, { recursive: true, force: true });
  rmSync(zip, { force: true });
  mkdirSync(dir, { recursive: true });
  const options = {
    absWorkingDir: ROOT,
    bundle: true,
    outdir: dir,
    target: config.esbuildTarget,
    legalComments: 'none',
    logLevel: 'warning',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  } as const;
  await Promise.all([
    esbuild({ ...options, entryPoints: ENTRIES, format: 'iife' }),
    esbuild({ ...options, entryPoints: [POPUP], format: 'iife', minify: true }),
    promisify(execFile)(process.execPath, [TAILWIND_CLI, '-i', POPUP_CSS, '-o', join(dir, 'popup.css'), '--minify'], { cwd: ROOT }),
  ]);
  STATIC_FILES.forEach((file) => {
    copyFileSync(join(ROOT, file), join(dir, basename(file)));
  });
  writeIcons(dir);
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifestFor(target, version), null, 2)}\n`);
  writeFileSync(zip, createZip(listFiles(dir).map((name) => ({ name, data: readFileSync(join(dir, name)) }))));
  return { dir, zip };
}

export async function build(opts: { outDir: string }): Promise<BuildResult> {
  const { version } = readJson<{ version: string }>('package.json');
  const [chrome, firefox] = await Promise.all([buildTarget('chrome', opts.outDir, version), buildTarget('firefox', opts.outDir, version)]);
  return { chromeDir: chrome.dir, firefoxDir: firefox.dir, chromeZip: chrome.zip, firefoxZip: firefox.zip };
}

if (import.meta.main) {
  const result = await build({ outDir: join(ROOT, 'dist') });
  console.log(
    Object.values(result)
      .map((path) => relative(ROOT, path))
      .join('\n'),
  );
}
