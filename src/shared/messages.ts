const TYPE = 'purefeed:marked-count';

export type MarkedCount = { type: typeof TYPE; count: number };

export const markedCount = (count: number): MarkedCount => ({ type: TYPE, count });

export function isMarkedCount(value: unknown): value is MarkedCount {
  const message = value as Partial<Record<keyof MarkedCount, unknown>> | null;
  return (
    typeof message === 'object' && message !== null && message.type === TYPE && Number.isInteger(message.count) && Number(message.count) >= 0
  );
}
