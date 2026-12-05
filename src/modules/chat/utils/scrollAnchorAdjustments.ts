/**
 * Link between the two things that keep a transcript reader's place: the
 * per-row height correction (useLazyRowObserver) and the restore after older
 * history is inserted (useChatSessionState).
 */

type WatchedHeights = {
  /** Applies any height change not yet corrected for, as the observer would. */
  correctNow: () => void;
  /** Records every watched element's current height as settled. */
  settle: () => void;
};

const trackers = new WeakMap<Element, WatchedHeights>();

export function setWatchedHeights(container: Element, tracker: WatchedHeights | null): void {
  if (tracker) trackers.set(container, tracker);
  else trackers.delete(container);
}

/**
 * Before the restore records the reader's position: a row above may have
 * changed height since the observer last ran, and once the restore settles
 * the heights that change would never be corrected.
 */
export function correctWatchedHeightsNow(container: Element): void {
  trackers.get(container)?.correctNow();
}

/**
 * After the restore: it measures the anchor row after the commit, so it already
 * covers every height change above it in that commit. Recording those heights
 * as settled keeps the row correction from applying them a second time.
 */
export function settleWatchedHeights(container: Element): void {
  trackers.get(container)?.settle();
}
