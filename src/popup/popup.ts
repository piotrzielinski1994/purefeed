import { storage } from '../compat/browser.ts';
import { DEBUG_KEY } from '../shared/settings.ts';

const box = document.getElementById('debug') as HTMLInputElement;
const local = storage();

export const ready = local.get(DEBUG_KEY).then((items) => {
  box.checked = items[DEBUG_KEY] === true;
});

box.addEventListener('change', () => {
  void local.set({ [DEBUG_KEY]: box.checked });
});
