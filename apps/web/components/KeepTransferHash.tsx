'use client';

import { useEffect } from 'react';
import { PENDING_HASH_KEY, KEEP_HASH } from '@/lib/transfer';

/**
 * 옮기기 링크(/#t=…)·조건 공유 링크(/#s=…)로 왔다가 로그인 화면으로 넘어오면 주소 끝이 이 화면에 남는다 (브라우저가 리디렉션에 붙여 준다).
 * Google로 다녀오면 사라지므로 이 탭에 맡겨 두고 주소에서는 지운다. 서버로는 보내지 않는다.
 * 로그인 뒤 첫 화면의 <head> 스크립트가 주소에 되돌려 놓는다 (layout.tsx)
 */
export function KeepTransferHash() {
  useEffect(() => {
    if (!KEEP_HASH.test(location.hash)) return;
    try {
      sessionStorage.setItem(PENDING_HASH_KEY, location.hash);
    } catch {
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
  }, []);
  return null;
}
