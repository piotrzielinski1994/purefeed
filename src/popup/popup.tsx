import { Button, cn, Input } from '@pziel/pureui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { hasOrigins, requestOrigins, sendMessage, storage } from '../compat/browser.ts';
import { PLATFORM_LABELS, PLATFORM_MATCHES, PLATFORMS, type SiteName } from '../shared/hosts.ts';
import { clearHistory, isCleared } from '../shared/messages.ts';
import { readSeen, windowKeys } from '../shared/seen-store.ts';
import {
  allowedPaths,
  allowKey,
  compilePattern,
  DEBUG_KEY,
  DEFAULT_SELECTORS,
  enabledKey,
  isEnabled,
  isValidSelector,
  selectorKey,
  storedPaths,
} from '../shared/settings.ts';

const EMPTY = 'No seen posts yet.';
const CLEARED = 'History cleared.';
const READ_ERROR = 'Could not read history.';
const CLEAR_ERROR = 'Could not clear history.';
const NO_COUNT = '-';
const REQUEST_ERROR = 'Could not request access.';
const INVALID = 'Invalid regular expression';
const INVALID_SELECTOR = 'Invalid CSS selector';

type Items = Record<string, unknown>;
type Pattern = { id: number; path: string; selector: string };
type Page = { selector: string; paths: Pattern[] };
type Pages = Record<SiteName, Page>;

const local = storage();
const format = (n: number): string => n.toLocaleString('en-US');
let nextId = 0;
const stored = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);
const toPages = (items: Items): Pages =>
  Object.fromEntries(
    PLATFORMS.map((site) => [
      site,
      {
        selector: stored(items[selectorKey(site)]) ?? DEFAULT_SELECTORS[site],
        paths: allowedPaths(site, items[allowKey(site)]).map((path) => ({ id: nextId++, ...path })),
      },
    ]),
  ) as Pages;
const isBadSelector = (selector: string): boolean => selector.trim() !== '' && !isValidSelector(selector);

function FieldError({ message }: { message: string | false }) {
  return message ? <p className="text-xs text-red-600 dark:text-red-400">{message}</p> : null;
}

function Switch({
  isOn,
  disabled,
  onToggle,
  ...props
}: {
  isOn: boolean;
  disabled: boolean;
  onToggle: () => void;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'relative flex h-5 w-9 shrink-0 items-center border border-border transition-colors disabled:opacity-50',
        isOn ? 'bg-primary' : 'bg-muted',
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn('block size-4 transition-transform', isOn ? 'translate-x-4 bg-primary-foreground' : 'translate-x-0.5 bg-foreground')}
      />
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-t py-3">
      <h2 className="text-sm font-medium">{title}</h2>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

function Popup() {
  const [items, setItems] = useState<Items | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | undefined>();
  const [pages, setPages] = useState<Pages | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [needsAccess, setNeedsAccess] = useState(false);
  const [isGranting, setIsGranting] = useState(false);
  const [accessError, setAccessError] = useState('');
  const focusId = useRef<number | null>(null);

  const load = (next?: string, now = Date.now()): Promise<void> =>
    local
      .get([
        ...PLATFORMS.flatMap((site) => windowKeys(site, now)),
        DEBUG_KEY,
        ...PLATFORMS.map(enabledKey),
        ...PLATFORMS.map(allowKey),
        ...PLATFORMS.map(selectorKey),
      ])
      .then(
        (read) => {
          setItems(read);
          setFailed(false);
          setNote(next);
          setPages((shown) => shown ?? toPages(read));
        },
        () => {
          setFailed(true);
          setIsConfirming(false);
        },
      );

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the popup opens
  useEffect(() => {
    void hasOrigins(PLATFORM_MATCHES).then(
      (granted) => setNeedsAccess(granted === false),
      () => undefined,
    );
    void load();
  }, []);

  const isReady = items !== null && !failed;
  const now = Date.now();
  const counts = PLATFORMS.map((site) => (isReady ? readSeen(items, site, now).size : null));
  const total = counts.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const message = failed ? READ_ERROR : isReady ? (note ?? (total === 0 ? EMPTY : '')) : '';

  const save = (key: string, value: unknown): void => {
    setItems((current) => (current ? { ...current, [key]: value } : current));
    void local.set({ [key]: value });
  };

  const changePaths = (site: SiteName, paths: Pattern[]): void => {
    setPages((current) => (current ? { ...current, [site]: { ...current[site], paths } } : current));
    void local.set({ [allowKey(site)]: storedPaths(paths) });
  };

  const changeSelector = (site: SiteName, selector: string): void => {
    setPages((current) => (current ? { ...current, [site]: { ...current[site], selector } } : current));
    void local.set({ [selectorKey(site)]: selector });
  };

  const remove = (): void => {
    setIsConfirming(false);
    setIsClearing(true);
    void sendMessage(clearHistory())
      .then(
        (response) => load(isCleared(response) ? CLEARED : CLEAR_ERROR),
        () => load(CLEAR_ERROR),
      )
      .finally(() => setIsClearing(false));
  };

  const grant = (): void => {
    const request = requestOrigins(PLATFORM_MATCHES);
    setIsGranting(true);
    setAccessError('');
    void request.then(
      (granted) => {
        setNeedsAccess(granted !== true);
        setIsGranting(false);
      },
      () => {
        setIsGranting(false);
        setAccessError(REQUEST_ERROR);
      },
    );
  };

  return (
    <div className="flex w-[30rem] flex-col px-3 pt-3">
      <div id="access" hidden={!needsAccess} className="mb-3 flex flex-col gap-2 border bg-muted/30 p-2">
        <p>PureFeed needs access to Reddit, Wykop and X.</p>
        <Button size="sm" className="self-start" disabled={isGranting} onClick={grant}>
          Grant access
        </Button>
        {accessError && (
          <p role="status" className="text-xs text-red-600 dark:text-red-400">
            {accessError}
          </p>
        )}
      </div>
      <table className="mb-3 w-full">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-1 text-left font-normal">Platform</th>
            <th className="py-1 text-right font-normal">Seen posts</th>
            <th className="py-1 pl-3 text-right font-normal">Hide seen</th>
          </tr>
        </thead>
        <tbody>
          {PLATFORMS.map((site, i) => (
            <tr key={site}>
              <td className="py-1">{PLATFORM_LABELS[site]}</td>
              <td className="py-1 text-right font-mono tabular-nums">{counts[i] === null ? NO_COUNT : format(counts[i])}</td>
              <td className="py-1 pl-3">
                <div className="flex justify-end">
                  <Switch
                    aria-label={`Hide seen posts on ${PLATFORM_LABELS[site]}`}
                    isOn={isReady && isEnabled(items[enabledKey(site)])}
                    disabled={!isReady}
                    onToggle={() => save(enabledKey(site), !isEnabled(items?.[enabledKey(site)]))}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Section
        title="Pages"
        hint="Posts are hidden and recorded only on a page whose path and query match an allowed path (regular expression), with its selector if set, else the post selector. An empty list allows every path."
      >
        {PLATFORMS.map((site) => {
          const label = PLATFORM_LABELS[site];
          const page = pages?.[site];
          const list = page?.paths ?? [];
          const change = (id: number, field: 'path' | 'selector', value: string): void =>
            changePaths(
              site,
              list.map((p) => (p.id === id ? { ...p, [field]: value } : p)),
            );
          return (
            <fieldset key={site} className="m-0 mt-2 flex min-w-0 flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-xs font-medium">{label}</legend>
              <Input
                type="text"
                aria-label={`Post selector on ${label}`}
                aria-invalid={isBadSelector(page?.selector ?? '')}
                title={isBadSelector(page?.selector ?? '') ? INVALID_SELECTOR : ''}
                placeholder={DEFAULT_SELECTORS[site]}
                disabled={!page}
                value={page?.selector ?? ''}
                onChange={(event) => changeSelector(site, event.target.value)}
                className="h-8 font-mono text-sm"
              />
              <FieldError message={isBadSelector(page?.selector ?? '') && INVALID_SELECTOR} />
              {list.map((pattern) => {
                const isInvalid = compilePattern(pattern.path) === null;
                const isInvalidSelector = isBadSelector(pattern.selector);
                return (
                  <div key={pattern.id} className="flex flex-col gap-0.5">
                    <div className="flex">
                      <Input
                        ref={(el) => {
                          if (el && focusId.current === pattern.id) {
                            focusId.current = null;
                            el.focus();
                          }
                        }}
                        type="text"
                        aria-label={`Allowed path on ${label}`}
                        aria-invalid={isInvalid}
                        title={isInvalid ? INVALID : ''}
                        value={pattern.path}
                        onChange={(event) => change(pattern.id, 'path', event.target.value)}
                        className="h-8 flex-1 font-mono text-sm"
                      />
                      <Input
                        type="text"
                        aria-label={`Selector for allowed path on ${label}`}
                        aria-invalid={isInvalidSelector}
                        title={isInvalidSelector ? INVALID_SELECTOR : ''}
                        placeholder="Post selector"
                        value={pattern.selector}
                        onChange={(event) => change(pattern.id, 'selector', event.target.value)}
                        className="h-8 flex-1 border-l-0 font-mono text-sm"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Remove allowed path on ${label}`}
                        className="border-l-0"
                        onClick={() =>
                          changePaths(
                            site,
                            list.filter((p) => p.id !== pattern.id),
                          )
                        }
                      >
                        Remove
                      </Button>
                    </div>
                    <FieldError message={isInvalid && INVALID} />
                    <FieldError message={isInvalidSelector && INVALID_SELECTOR} />
                  </div>
                );
              })}
              <Button
                variant="outline"
                className="self-start"
                size="sm"
                aria-label={`Add allowed path on ${label}`}
                disabled={pages === null || failed}
                onClick={() => {
                  const id = nextId++;
                  focusId.current = id;
                  changePaths(site, [...list, { id, path: '', selector: '' }]);
                }}
              >
                Add path
              </Button>
            </fieldset>
          );
        })}
      </Section>
      <Section title="Display">
        <div className="flex items-center gap-2">
          <Switch
            id="debug"
            isOn={isReady && items[DEBUG_KEY] === true}
            disabled={!isReady}
            onToggle={() => save(DEBUG_KEY, items?.[DEBUG_KEY] !== true)}
          />
          <label htmlFor="debug" className="text-xs text-muted-foreground">
            Debug mode: outline seen posts instead of hiding them
          </label>
        </div>
      </Section>
      <Section title="History">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            hidden={isConfirming}
            disabled={!isReady || total === 0 || isClearing}
            onClick={() => setIsConfirming(true)}
          >
            Clear history
          </Button>
          <span hidden={!isConfirming} className="flex items-center gap-2">
            <span>{`Delete ${format(total)} seen posts?`}</span>
            <Button variant="destructive" size="sm" onClick={remove}>
              Delete
            </Button>
            <Button variant="outline" size="sm" onClick={() => setIsConfirming(false)}>
              Cancel
            </Button>
          </span>
        </div>
        <p role="status" className="min-h-4 text-xs text-muted-foreground">
          {message}
        </p>
      </Section>
    </div>
  );
}

const media = matchMedia('(prefers-color-scheme: dark)');
const applyMode = (): void => {
  document.documentElement.classList.toggle('dark', media.matches);
};
applyMode();
media.addEventListener('change', applyMode);

const root = document.getElementById('root');
if (root) createRoot(root).render(<Popup />);
