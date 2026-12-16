import type { Local } from '../compat/browser.ts';
import type { SiteName } from '../shared/hosts.ts';
import { bucketKey, dayOf, isBucket, isSeenKey, planSweep } from '../shared/seen-store.ts';

export function createSeenWriter(local: Local) {
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = (job: () => Promise<void>): Promise<void> => {
    const run = chain.then(job);
    chain = run.catch(() => undefined);
    return run;
  };

  const sweep = (): Promise<void> =>
    enqueue(async () => {
      const { set, remove } = planSweep(await local.get(null), Date.now());
      if (Object.keys(set).length) await local.set(set);
      if (remove.length) await local.remove(remove);
    });

  const record = (site: SiteName, id: string, at: number): Promise<void> =>
    enqueue(async () => {
      const key = bucketKey(site, dayOf(at));
      const { [key]: stored } = await local.get([key]);
      const bucket = isBucket(stored) ? stored : {};
      const previous = bucket[id];
      await local.set({ [key]: { ...bucket, [id]: typeof previous === 'number' ? Math.max(previous, at) : at } });
      if (stored === undefined) void sweep().catch(() => undefined);
    });

  const clear = (): Promise<void> =>
    enqueue(async () => {
      await local.remove(Object.keys(await local.get(null)).filter(isSeenKey));
    });

  return { record, clear, sweep };
}
