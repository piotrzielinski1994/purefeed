import { Button, cn, Input } from '@pziel/pureui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { hasOrigins, requestOrigins, sendMessage, storage } from '../compat/browser.ts';
import { PLATFORM_LABELS, PLATFORM_MATCHES, PLATFORMS, type SiteName } from '../shared/hosts.ts';
import { clearHistory, isCleared } from '../shared/messages.ts';
import { readSeen, windowKeys } from '../shared/seen-store.ts';
import { allowedPatterns, allowKey, compilePattern, DEBUG_KEY, enabledKey, isEnabled } from '../shared/settings.ts';

const EMPTY = 'No seen posts yet.';
const CLEARED = 'History cleared.';
const READ_ERROR = 'Could not read history.';
const CLEAR_ERROR = 'Could not clear history.';
const NO_COUNT = '-';
const REQUEST_ERROR = 'Could not request access.';
const INVALID = 'Invalid regular expression';

type Items = Record<string, unknown>;
type Pattern = { id: number; value: string };
type Patterns = Record<SiteName, Pattern[]>;

const local = storage();
const format = (n: number): string => n.toLocaleString('en-US');
let nextId = 0;
const toPatterns = (items: Items): Patterns =>
  Object.fromEntries(
    PLATFORMS.map((site) => [site, allowedPatterns(site, items[allowKey(site)]).map((value) => ({ id: nextId++, value }))]),
  ) as Patterns;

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
  const [patterns, setPatterns] = useState<Patterns | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [needsAccess, setNeedsAccess] = useState(false);
  const [isGranting, setIsGranting] = useState(false);
  const [accessError, setAccessError] = useState('');
  const focusId = useRef<number | null>(null);

  const load = (next?: string, now = Date.now()): Promise<void> =>
    local
      .get([...PLATFORMS.flatMap((site) => windowKeys(site, now)), DEBUG_KEY, ...PLATFORMS.map(enabledKey), ...PLATFORMS.map(allowKey)])
      .then(
        (read) => {
          setItems(read);
          setFailed(false);
          setNote(next);
          setPatterns((shown) => shown ?? toPatterns(read));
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

  const changePatterns = (site: SiteName, next: Pattern[]): void => {
    setPatterns((current) => (current ? { ...current, [site]: next } : current));
    void local.set({
      [allowKey(site)]: allowedPatterns(
        site,
        next.map((p) => p.value),
      ),
    });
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
    <div className="flex w-[22rem] flex-col px-3 pt-3">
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
        title="Allowed paths"
        hint="Hide and record only where path and query match one regular expression; an empty list allows every path."
      >
        {PLATFORMS.map((site) => {
          const label = PLATFORM_LABELS[site];
          const list = patterns?.[site] ?? [];
          return (
            <fieldset key={site} className="m-0 mt-2 flex min-w-0 flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-xs font-medium">{label}</legend>
              {list.map((pattern) => {
                const isInvalid = compilePattern(pattern.value) === null;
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
                        value={pattern.value}
                        onChange={(event) =>
                          changePatterns(
                            site,
                            list.map((p) => (p.id === pattern.id ? { ...p, value: event.target.value } : p)),
                          )
                        }
                        className="h-8 flex-1 font-mono text-sm"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Remove allowed path on ${label}`}
                        className="border-l-0"
                        onClick={() =>
                          changePatterns(
                            site,
                            list.filter((p) => p.id !== pattern.id),
                          )
                        }
                      >
                        Remove
                      </Button>
                    </div>
                    {isInvalid && <p className="text-xs text-red-600 dark:text-red-400">{INVALID}</p>}
                  </div>
                );
              })}
              <Button
                variant="outline"
                className="self-start"
                size="sm"
                aria-label={`Add allowed path on ${label}`}
                disabled={patterns === null || failed}
                onClick={() => {
                  const id = nextId++;
                  focusId.current = id;
                  changePatterns(site, [...list, { id, value: '' }]);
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
