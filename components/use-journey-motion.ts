'use client';

import { useEffect, type RefObject } from 'react';

/** Progressive enhancement: content stays readable without JavaScript or motion. */
export function useJourneyMotion(ref: RefObject<HTMLElement | null>, disabled: boolean, key: string) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let observer: IntersectionObserver | undefined;
    let frame = 0;
    const clear = () => {
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      root.removeAttribute('data-journey-motion');
      root.querySelectorAll<HTMLElement>('[data-journey-reveal]').forEach(el => { el.removeAttribute('data-revealed'); });
    };
    const start = () => {
      clear();
      if (disabled || preference.matches || !('IntersectionObserver' in window)) return;
      const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-journey-reveal]'));
      for (const el of elements) el.dataset.revealed = el.getBoundingClientRect().top < window.innerHeight * .92 ? 'true' : 'false';
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) { (entry.target as HTMLElement).dataset.revealed = 'true'; observer?.unobserve(entry.target); }
      }, { rootMargin: '0px 0px -7% 0px', threshold: 0 });
      elements.forEach(el => { if (el.dataset.revealed === 'false') observer?.observe(el); });
      frame = requestAnimationFrame(() => { root.dataset.journeyMotion = 'on'; });
    };
    const showFocused = (event: FocusEvent) => {
      const element = (event.target as HTMLElement)?.closest<HTMLElement>('[data-journey-reveal]');
      if (element) element.dataset.revealed = 'true';
    };
    start();
    preference.addEventListener('change', start);
    root.addEventListener('focusin', showFocused);
    return () => { clear(); preference.removeEventListener('change', start); root.removeEventListener('focusin', showFocused); };
  }, [ref, disabled, key]);
}
