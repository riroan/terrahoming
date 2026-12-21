'use client';

import { useEffect } from 'react';
import { PENDING_TRANSFER_KEY, TRANSFER_HASH } from '@/lib/transfer';

/**
 * 옮기기 링크(/#t=…)로 왔다가 로그인 화면으로 넘어오면 주소 끝의 #t=…가 이 화면에 남는다 (브라우저가 리디렉션에 붙여 준다).
 * Google로 다녀오면 사라지므로 이 탭에 맡겨 두고 주소에서는 지운다. 서버로는 보내지 않는다
 */
export function KeepTransferHash() {
  useEffect(() => {
    if (!TRANSFER_HASH.test(location.hash)) return;
    try {
      sessionStorage.setItem(PENDING_TRANSFER_KEY, location.hash);
    } catch {
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
  }, []);
  return null;
}
