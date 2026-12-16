import { browserStarted, extensionInstalled, messageReceived, setBadgeText, storage } from '../compat/browser.ts';
import { isClearHistory, isMarkedCount, isSeenPost } from '../shared/messages.ts';
import { createSeenWriter } from './seen-writer.ts';

const MAX_SHOWN = 999;

const writer = createSeenWriter(storage());

function badgeText(count: number): string {
  if (count === 0) return '';
  return count > MAX_SHOWN ? `${MAX_SHOWN}+` : String(count);
}

const sweep = (): void => {
  void writer.sweep().catch(() => undefined);
};

extensionInstalled().addListener(sweep);
browserStarted().addListener(sweep);

messageReceived().addListener((message, sender, sendResponse) => {
  if (isSeenPost(message)) {
    void writer.record(message.site, message.id, message.at).catch(() => undefined);
    return false;
  }
  if (isClearHistory(message)) {
    void writer.clear().then(
      () => sendResponse({ ok: true }),
      () => sendResponse({ ok: false }),
    );
    return true;
  }
  const tabId = sender.tab?.id;
  if (tabId === undefined || !isMarkedCount(message)) return false;
  void setBadgeText({ tabId, text: badgeText(message.count) }).catch(() => undefined);
  return false;
});
