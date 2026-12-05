import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';

import { setWatchedHeights } from '@/modules/chat/utils/scrollAnchorAdjustments';

/** How far beyond the viewport a transcript row keeps (or gains) its mounted content. */
const LAZY_ROW_VIEWPORT_MARGIN_PX = 1200;

export type LazyRowObserver = {
  /** Starts watching an element; returns the matching cleanup. */
  observe: (
    element: Element,
    onNearViewportChange: (isNearViewport: boolean) => void,
  ) => () => void;
  /**
   * Keeps the reader's place when this element changes height while wholly
   * above the viewport, without lazy mounting. For the status lines above
   * the first row.
   */
  observeHeight: (element: Element) => () => void;
};

/**
 * One shared IntersectionObserver for every LazyMessageRow of a transcript,
 * rooted at its scroll container. Returns null where IntersectionObserver does
 * not exist (jsdom), which keeps every row permanently mounted — the
 * pre-existing behavior.
 *
 * Also keeps the reader's place when a watched element above the viewport
 * changes height, mostly a placeholder (estimated height) mounting its real
 * content as the reader scrolls up toward it. The pane turns browser scroll
 * anchoring off (Firefox did not apply it to these rows), so this is the only
 * correction. ResizeObserver runs after layout and before paint, so the shift
 * is never drawn.
 */
export function useLazyRowObserver(
  scrollContainerRef: RefObject<HTMLDivElement>,
): LazyRowObserver | null {
  const observerRef = useRef<IntersectionObserver | null>(null);
  const callbacksRef = useRef(new Map<Element, (isNearViewport: boolean) => void>());
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  /** Last height seen for each watched element (absent until first measured). */
  const heightsRef = useRef(new Map<Element, number>());
  const watchedRef = useRef(new Set<Element>());
  const isSupported = typeof IntersectionObserver !== 'undefined';

  useEffect(() => () => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    resizeObserverRef.current?.disconnect();
    resizeObserverRef.current = null;
  }, []);

  /** Moves the view by the height change of the given elements above it. */
  const correctHeights = useCallback((elements: Iterable<Element>) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top;
    let shift = 0;
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      // 0x0 means a hidden (display:none) tab, not a real height.
      if (rect.width === 0 && rect.height === 0) continue;
      const previous = heightsRef.current.get(element);
      heightsRef.current.set(element, rect.height);
      if (previous === undefined || previous === rect.height) continue;
      // Only elements that were wholly above the viewport; a change inside
      // a visible row is the reader's to see.
      if (rect.top + previous <= containerTop) shift += rect.height - previous;
    }
    if (shift !== 0) container.scrollTop += shift;
  }, [scrollContainerRef]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return undefined;
    setWatchedHeights(container, {
      correctNow: () => correctHeights(watchedRef.current),
      settle: () => {
        for (const element of watchedRef.current) {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          heightsRef.current.set(element, rect.height);
        }
      },
    });
    return () => setWatchedHeights(container, null);
  }, [scrollContainerRef, correctHeights]);

  const observeHeight = useCallback<LazyRowObserver['observeHeight']>((element) => {
    if (typeof ResizeObserver === 'undefined') return () => {};
    if (!resizeObserverRef.current) {
      resizeObserverRef.current = new ResizeObserver((entries) => {
        correctHeights(entries.map((entry) => entry.target));
      });
    }
    const resizeObserver = resizeObserverRef.current;
    // Measured now, not at the observer's first delivery: a row inserted
    // above the reader can mount its content before that delivery, and the
    // change from its placeholder height would then never be corrected.
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) heightsRef.current.set(element, rect.height);
    resizeObserver.observe(element);
    watchedRef.current.add(element);
    return () => {
      resizeObserver.unobserve(element);
      watchedRef.current.delete(element);
      heightsRef.current.delete(element);
    };
  }, [correctHeights]);

  const observe = useCallback<LazyRowObserver['observe']>((element, onNearViewportChange) => {
    if (!observerRef.current) {
      observerRef.current = new IntersectionObserver((observerEntries) => {
        for (const entry of observerEntries) {
          // A zero-sized rect means the row is inside a display:none subtree
          // (the Chat tab is hidden), not that the user scrolled away — keep
          // the row's state, and its recorded height, intact.
          if (
            !entry.isIntersecting
            && entry.boundingClientRect.width === 0
            && entry.boundingClientRect.height === 0
          ) {
            continue;
          }
          callbacksRef.current.get(entry.target)?.(entry.isIntersecting);
        }
      }, {
        root: scrollContainerRef.current,
        rootMargin: `${LAZY_ROW_VIEWPORT_MARGIN_PX}px 0px`,
      });
    }

    callbacksRef.current.set(element, onNearViewportChange);
    observerRef.current.observe(element);
    const stopHeight = observeHeight(element);
    return () => {
      callbacksRef.current.delete(element);
      observerRef.current?.unobserve(element);
      stopHeight();
    };
  }, [scrollContainerRef, observeHeight]);

  // Identity-stable so each row's observe effect runs once, not per render.
  return useMemo(
    () => (isSupported ? { observe, observeHeight } : null),
    [isSupported, observe, observeHeight],
  );
}
