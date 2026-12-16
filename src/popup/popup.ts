import { hasOrigins, requestOrigins, sendMessage, storage } from '../compat/browser.ts';
import { PLATFORM_LABELS, PLATFORM_MATCHES, PLATFORMS } from '../shared/hosts.ts';
import { clearHistory, isCleared } from '../shared/messages.ts';
import { readSeen, windowKeys } from '../shared/seen-store.ts';
import { compilePattern, DEBUG_KEY, enabledKey, excludeKey, excludePatterns, isEnabled } from '../shared/settings.ts';

const EMPTY = 'No seen posts yet.';
const CLEARED = 'History cleared.';
const READ_ERROR = 'Could not read history.';
const CLEAR_ERROR = 'Could not clear history.';
const NO_COUNT = '-';
const REQUEST_ERROR = 'Could not request access.';
const INVALID = 'Invalid regular expression';

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const local = storage();
const debug = byId<HTMLInputElement>('debug');
const clear = byId<HTMLButtonElement>('clear');
const confirmRow = byId('confirm');
const confirmText = byId('confirm-text');
const message = byId('message');
const access = byId('access');
const grant = byId<HTMLButtonElement>('grant');
const accessMessage = byId('access-message');
const platforms = byId<HTMLTableSectionElement>('platforms');
const rows = PLATFORMS.map((site) => {
  const row = platforms.insertRow();
  row.insertCell().textContent = PLATFORM_LABELS[site];
  const count = row.insertCell();
  count.className = 'count';
  count.textContent = NO_COUNT;
  const toggle = row.insertCell();
  toggle.className = 'toggle';
  const box = toggle.appendChild(document.createElement('input'));
  box.type = 'checkbox';
  box.setAttribute('aria-label', `Hide seen posts on ${PLATFORM_LABELS[site]}`);
  box.disabled = true;
  return { site, box, count };
});
const excludes = byId('excludes');
const lists = PLATFORMS.map((site) => {
  const label = PLATFORM_LABELS[site];
  const set = excludes.appendChild(document.createElement('fieldset'));
  set.appendChild(document.createElement('legend')).textContent = label;
  const list = set.appendChild(document.createElement('div'));
  const add = set.appendChild(document.createElement('button'));
  add.type = 'button';
  add.textContent = 'Add path';
  add.setAttribute('aria-label', `Add excluded path on ${label}`);
  add.disabled = true;
  const save = (): void => {
    const values = [...list.querySelectorAll('input')].map((input) => input.value);
    void local.set({ [excludeKey(site)]: excludePatterns(values) });
  };
  const addPattern = (value: string): HTMLInputElement => {
    const row = list.appendChild(document.createElement('div'));
    row.className = 'pattern';
    const input = row.appendChild(document.createElement('input'));
    input.type = 'text';
    input.value = value;
    input.setAttribute('aria-label', `Excluded path on ${label}`);
    const check = (): void => {
      const invalid = compilePattern(input.value) === null;
      input.setAttribute('aria-invalid', String(invalid));
      input.title = invalid ? INVALID : '';
    };
    check();
    input.addEventListener('input', () => {
      check();
      save();
    });
    const remove = row.appendChild(document.createElement('button'));
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove excluded path on ${label}`);
    remove.addEventListener('click', () => {
      row.remove();
      save();
    });
    return input;
  };
  add.addEventListener('click', () => addPattern('').focus());
  return { site, add, addPattern };
});
const format = (n: number): string => n.toLocaleString('en-US');

let total = 0;
let patternsShown = false;

const showClear = (): void => {
  confirmRow.hidden = true;
  clear.hidden = false;
};

function render(items: Record<string, unknown>, note?: string): void {
  const now = Date.now();
  total = rows
    .map(({ site, box, count }) => {
      const n = readSeen(items, site, now).size;
      count.textContent = format(n);
      box.checked = isEnabled(items[enabledKey(site)]);
      box.disabled = false;
      return n;
    })
    .reduce((sum, n) => sum + n, 0);
  lists.forEach(({ site, add, addPattern }) => {
    if (!patternsShown) excludePatterns(items[excludeKey(site)]).forEach(addPattern);
    add.disabled = false;
  });
  patternsShown = true;
  debug.checked = items[DEBUG_KEY] === true;
  debug.disabled = false;
  clear.disabled = total === 0;
  message.textContent = note ?? (total === 0 ? EMPTY : '');
}

function fail(): void {
  rows.forEach(({ box, count }) => {
    count.textContent = NO_COUNT;
    box.disabled = true;
  });
  lists.forEach(({ add }) => {
    add.disabled = true;
  });
  debug.disabled = true;
  showClear();
  clear.disabled = true;
  message.textContent = READ_ERROR;
}

const load = (note?: string, now = Date.now()): Promise<void> =>
  local
    .get([...PLATFORMS.flatMap((site) => windowKeys(site, now)), DEBUG_KEY, ...PLATFORMS.map(enabledKey), ...PLATFORMS.map(excludeKey)])
    .then((items) => render(items, note), fail);

debug.addEventListener('change', () => {
  void local.set({ [DEBUG_KEY]: debug.checked });
});

rows.forEach(({ site, box }) => {
  box.addEventListener('change', () => {
    void local.set({ [enabledKey(site)]: box.checked });
  });
});

clear.addEventListener('click', () => {
  confirmText.textContent = `Delete ${format(total)} seen posts?`;
  clear.hidden = true;
  confirmRow.hidden = false;
});

byId('cancel').addEventListener('click', showClear);

byId('delete').addEventListener('click', () => {
  showClear();
  clear.disabled = true;
  void sendMessage(clearHistory()).then(
    (response) => load(isCleared(response) ? CLEARED : CLEAR_ERROR),
    () => load(CLEAR_ERROR),
  );
});

grant.addEventListener('click', () => {
  const request = requestOrigins(PLATFORM_MATCHES);
  grant.disabled = true;
  accessMessage.textContent = '';
  void request.then(
    (granted) => {
      access.hidden = granted === true;
      grant.disabled = false;
    },
    () => {
      grant.disabled = false;
      accessMessage.textContent = REQUEST_ERROR;
    },
  );
});

void hasOrigins(PLATFORM_MATCHES).then(
  (granted) => {
    access.hidden = granted !== false;
  },
  () => undefined,
);
void load();
