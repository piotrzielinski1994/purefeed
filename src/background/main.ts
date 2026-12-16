import { messageReceived, setBadgeText } from '../compat/browser.ts';
import { isMarkedCount } from '../shared/messages.ts';

const MAX_SHOWN = 999;

function badgeText(count: number): string {
  if (count === 0) return '';
  return count > MAX_SHOWN ? `${MAX_SHOWN}+` : String(count);
}

messageReceived().addListener((message, sender) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined || !isMarkedCount(message)) return;
  void setBadgeText({ tabId, text: badgeText(message.count) }).catch(() => undefined);
});
