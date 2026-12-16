import { hasOrigins, requestOrigins, sendMessage, storage } from '../compat/browser.ts';
import { PLATFORM_LABELS, PLATFORM_MATCHES, PLATFORMS } from '../shared/hosts.ts';
import { clearHistory, isCleared } from '../shared/messages.ts';
import { readSeen, windowKeys } from '../shared/seen-store.ts';
import { DEBUG_KEY, enabledKey, isEnabled } from '../shared/settings.ts';

const EMPTY = 'No seen posts yet.';
const CLEARED = 'History cleared.';
const READ_ERROR = 'Could not read history.';
const CLEAR_ERROR = 'Could not clear history.';
const NO_COUNT = '-';
const REQUEST_ERROR = 'Could not request access.';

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
const format = (n: number): string => n.toLocaleString('en-US');

let total = 0;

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
  debug.disabled = true;
  showClear();
  clear.disabled = true;
  message.textContent = READ_ERROR;
}

const load = (note?: string, now = Date.now()): Promise<void> =>
  local
    .get([...PLATFORMS.flatMap((site) => windowKeys(site, now)), DEBUG_KEY, ...PLATFORMS.map(enabledKey)])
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
