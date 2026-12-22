'use client';

import { useEffect } from 'react';
import { REST_FONT_CSS } from '@/lib/fontFiles';

/**
 * 앱 글꼴 한 파일(APP_FONT)에 없는 글자(단지 이름의 드문 글자 등)를 위한 조각 목록.
 * 목록만 67KB라 첫 화면을 막지 않게 화면이 다 뜬 뒤에 건다. 조각은 그 글자가 화면에 나올 때만 받는다
 */
export function RestFonts() {
  useEffect(() => {
    const add = () => {
      if (document.querySelector(`link[href="${REST_FONT_CSS}"]`)) return;
      document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: REST_FONT_CSS }));
    };
    const later = () => ('requestIdleCallback' in window ? window.requestIdleCallback(add, { timeout: 3000 }) : setTimeout(add, 500));
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later, { once: true });
    return () => window.removeEventListener('load', later);
  }, []);
  return null;
}
