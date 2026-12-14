import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const WORKFLOW_PATH = join(ROOT, '.github', 'workflows', 'verify.yml');
const SCRIPTS: Record<string, string> = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;

type Entries = Map<string, string>;
type Step = Record<string, string>;

const unquote = (value: string): string => value.trim().replace(/^(['"])(.*)\1$/, '$2');
const indentOf = (line: string): number => line.length - line.trimStart().length;

function parseYaml(text: string): Entries {
  const out: Entries = new Map();
  const stack: { indent: number; key: string }[] = [];
  const items = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].replace(/(^|\s)#.*$/, '');
    if (line.trim() === '') continue;
    let indent = indentOf(line);
    let rest = line.trim();
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const pathOf = (key?: string): string => [...stack.map((s) => s.key), ...(key === undefined ? [] : [key])].join('.');
    if (rest === '-' || rest.startsWith('- ')) {
      const parent = pathOf();
      const index = items.get(parent) ?? 0;
      items.set(parent, index + 1);
      stack.push({ indent, key: String(index) });
      const item = rest.slice(1);
      indent += 1 + indentOf(item);
      rest = item.trim();
      if (rest === '') continue;
    }
    const pair = /^("[^"]*"|'[^']*'|[^\s'"][^:]*?):(?:\s+(.*))?$/.exec(rest);
    if (!pair) {
      out.set(pathOf(), unquote(rest));
      continue;
    }
    const key = unquote(pair[1]);
    let value = pair[2] ?? '';
    if (/^[|>][-+0-9]*$/.test(value.trim())) {
      const block: string[] = [];
      while (n + 1 < lines.length && (lines[n + 1].trim() === '' || indentOf(lines[n + 1]) > indent)) block.push(lines[++n].trim());
      value = block.join('\n');
    }
    out.set(pathOf(key), unquote(value));
    stack.push({ indent, key });
  }
  return out;
}

const childKeys = (yaml: Entries, prefix: string): string[] => [
  ...new Set([...yaml.keys()].filter((k) => k.startsWith(`${prefix}.`)).map((k) => k.slice(prefix.length + 1).split('.')[0])),
];

function list(yaml: Entries, path: string): string[] {
  const value = yaml.get(path) ?? '';
  if (value.startsWith('[')) return value.slice(1, -1).split(',').map(unquote).filter(Boolean);
  if (value !== '') return [value];
  return childKeys(yaml, path).map((index) => yaml.get(`${path}.${index}`) ?? '');
}

function workflow(): { text: string; yaml: Entries; job: string; steps: Step[] } {
  if (!existsSync(WORKFLOW_PATH)) throw new Error('.github/workflows/verify.yml does not exist');
  const text = readFileSync(WORKFLOW_PATH, 'utf8');
  const yaml = parseYaml(text);
  const job = childKeys(yaml, 'jobs')[0] ?? '';
  const steps = childKeys(yaml, `jobs.${job}.steps`).map((index) =>
    Object.fromEntries(childKeys(yaml, `jobs.${job}.steps.${index}`).map((key) => [key, yaml.get(`jobs.${job}.steps.${index}.${key}`) ?? ''])),
  );
  return { text, yaml, job, steps };
}

const runsOf = (steps: Step[]): string => steps.map((step) => step.run ?? '').join('\n');
const triggersOf = (yaml: Entries): string[] => [...childKeys(yaml, 'on'), ...list(yaml, 'on')];
const chain = (script: string): string[] => script.split('&&').map((part) => part.trim());

describe('CI verify workflow .github/workflows/verify.yml (STACK-F2)', () => {
  it('should start one run on every push to main if a commit is pushed to main (AC-001, TC-001)', () => {
    const { yaml } = workflow();
    expect(triggersOf(yaml)).toContain('push');
    expect(list(yaml, 'on.push.branches')).toEqual(['main']);
    for (const filter of ['branches-ignore', 'paths', 'paths-ignore']) expect(yaml.has(`on.push.${filter}`)).toBe(false);
  });

  it('should start one run for every opened or updated pull request and none for a push to another branch if no pull request exists (AC-002, TC-005)', () => {
    const { yaml } = workflow();
    expect(triggersOf(yaml)).toContain('pull_request');
    for (const filter of ['branches', 'branches-ignore', 'paths', 'paths-ignore']) expect(yaml.has(`on.pull_request.${filter}`)).toBe(false);
    const types = list(yaml, 'on.pull_request.types');
    expect(types.length === 0 || (types.includes('opened') && types.includes('synchronize'))).toBe(true);
    expect(list(yaml, 'on.push.branches')).toEqual(['main']);
  });

  it('should check out, install the mise.toml tools, run npm ci and then npm run verify if the job runs, pinning no tool version itself (AC-003, TC-002)', () => {
    const { text, steps } = workflow();
    const order = [
      steps.findIndex((step) => (step.uses ?? '').startsWith('actions/checkout@')),
      steps.findIndex((step) => (step.uses ?? '').startsWith('jdx/mise-action@')),
      steps.findIndex((step) => /\bnpm ci\b/.test(step.run ?? '')),
      steps.findIndex((step) => /\bnpm run verify\b/.test(step.run ?? '')),
    ];
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(text).not.toMatch(/node-version|setup-node|\bapt(-get)?\b|26\.13\.1|9\.0\.2/);
  });

  it('should generate the test assets inside npm run verify if the checkout has no generated assets (AC-004, TC-003)', () => {
    const { text, steps } = workflow();
    const runs = runsOf(steps);
    expect(runs).toMatch(/\bnpm run verify\b/);
    expect(runs).not.toMatch(/npm run assets|generate-assets|ffmpeg/);
    expect(text).not.toContain('test/assets/generated');
  });

  it('should fail the run if any part of npm run verify exits non-zero (AC-005, TC-006)', () => {
    const { text, steps } = workflow();
    const runs = runsOf(steps);
    expect(runs).toMatch(/\bnpm run verify\b/);
    expect(runs).not.toMatch(/\|\||set \+e/);
    expect(text).not.toContain('continue-on-error');
    for (const script of [SCRIPTS.verify, SCRIPTS.test]) {
      for (const part of chain(script)) expect(part).not.toMatch(/[;|&]/);
    }
    expect(chain(SCRIPTS.verify)).toEqual(['npm run lint', 'npm run typecheck', 'npm test', 'npm run build', 'npm run lint:firefox']);
  });

  it('should run test:perf as part of npm test if the workflow runs npm run verify (AC-006, TC-004)', () => {
    const { steps } = workflow();
    const runs = runsOf(steps);
    expect(runs).toMatch(/\bnpm run verify\b/);
    expect(runs).not.toMatch(/perf|--exclude|--project|\s-t\s/);
    expect(chain(SCRIPTS.verify)).toContain('npm test');
    expect(chain(SCRIPTS.test)).toContain('npm run test:perf');
  });

  it('should grant the token read-only repo contents and read no secret if the workflow runs (AC-007, TC-007)', () => {
    const { text, yaml } = workflow();
    expect(yaml.get('permissions.contents')).toBe('read');
    const grants = [...yaml].filter(([key]) => key.split('.').includes('permissions')).map(([, value]) => value);
    expect(grants.filter((value) => /write/.test(value))).toEqual([]);
    expect(text).not.toMatch(/\bsecrets\b|github\.token/);
  });

  it('should cancel the job after 30 minutes if a step hangs (AC-008, TC-008)', () => {
    const { yaml, job } = workflow();
    expect(yaml.get(`jobs.${job}.timeout-minutes`)).toBe('30');
  });

  it('should run no Playwright E2E and install no Playwright browser if the workflow runs (AC-009, TC-009)', () => {
    const { text } = workflow();
    expect(text).not.toMatch(/playwright|test:e2e/i);
    expect(SCRIPTS.verify).not.toMatch(/e2e|playwright/i);
  });

  it('should run one job on ubuntu-latest with no matrix if the workflow runs (AC-010, TC-010)', () => {
    const { yaml, job } = workflow();
    expect(childKeys(yaml, 'jobs')).toHaveLength(1);
    expect(yaml.get(`jobs.${job}.runs-on`)).toBe('ubuntu-latest');
    expect(yaml.has(`jobs.${job}.strategy`)).toBe(false);
  });
});
