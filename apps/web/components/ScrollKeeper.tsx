'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/** 자료가 늦게 와서 화면이 아직 짧을 때 이만큼까지 기다린다 */
const WAIT_MS = 4000;
/** 높이가 이만큼 그대로면 다 그려진 것으로 본다 */
const STILL_MS = 400;

/**
 * 뒤로·앞으로 가기로 돌아오면 보던 자리로 돌려놓는다.
 * 시세 지도는 거래 자료를 받은 뒤에야 길어져서, 브라우저가 자리를 되돌리는 순간에는 짧아 늘 맨 위로 갔다.
 */
export function ScrollKeeper() {
  const path = usePathname();
  const shown = useRef(path);
  useEffect(() => {
    shown.current = path;
  }, [path]);
  useEffect(() => {
    const at = new Map<string, number>();
    let running = false;
    let frame = 0;
    const stop = () => {
      running = false;
      cancelAnimationFrame(frame);
    };
    const onScroll = () => {
      if (!running) at.set(window.location.pathname, window.scrollY);
    };
    const onPop = () => {
      stop();
      const to = window.location.pathname;
      const y = at.get(to) ?? 0;
      // 같은 화면 안의 이동(#)은 브라우저에 맡긴다
      if (to === shown.current || y < 1) return;
      running = true;
      const began = performance.now();
      let height = 0;
      let since = began;
      const step = (now: number) => {
        if (!running) return;
        const h = document.documentElement.scrollHeight;
        if (h !== height) {
          height = h;
          since = now;
        }
        const ready = shown.current === to && h - window.innerHeight >= y;
        if (ready && Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: 'instant' });
        if (now - began > WAIT_MS || (ready && now - since > STILL_MS)) return stop();
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onPop);
    // 기다리는 사이 직접 움직이면 그만둔다
    const input = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const e of input) window.addEventListener(e, stop, { passive: true });
    return () => {
      stop();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onPop);
      for (const e of input) window.removeEventListener(e, stop);
    };
  }, []);
  return null;
}
