export const DWELL_MS = 1000;
const THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20);

export function isVisibleEnough(ratio: number, visibleHeight: number, viewportHeight: number): boolean {
  return ratio >= 0.5 || visibleHeight >= viewportHeight * 0.5;
}

export function createDwellTracker(onSeen: (el: Element) => void): { observe(el: Element): void } {
  const timers = new Map<Element, ReturnType<typeof setTimeout>>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const viewport = entry.rootBounds?.height ?? window.innerHeight;
        const visible = entry.isIntersecting && isVisibleEnough(entry.intersectionRatio, entry.intersectionRect.height, viewport);
        const timer = timers.get(entry.target);
        if (visible && timer === undefined) {
          timers.set(
            entry.target,
            setTimeout(() => {
              timers.delete(entry.target);
              onSeen(entry.target);
            }, DWELL_MS),
          );
        } else if (!visible && timer !== undefined) {
          clearTimeout(timer);
          timers.delete(entry.target);
        }
      }
    },
    { threshold: THRESHOLDS },
  );
  return { observe: (el) => observer.observe(el) };
}
