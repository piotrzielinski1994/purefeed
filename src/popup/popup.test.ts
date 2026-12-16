import { expect, it, vi } from 'vitest';

it('shows the stored debug setting and saves the checkbox state', async () => {
  const store: Record<string, unknown> = { 'setting:debug': true };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => (key in store ? { [key]: store[key] } : {}),
        set: async (items: Record<string, unknown>) => Object.assign(store, items),
      },
    },
  });
  document.body.innerHTML = '<input type="checkbox" id="debug" />';
  const box = document.getElementById('debug') as HTMLInputElement;

  await (await import('./popup.ts')).ready;
  expect(box.checked).toBe(true);

  box.click();
  expect(store['setting:debug']).toBe(false);
  vi.unstubAllGlobals();
});
