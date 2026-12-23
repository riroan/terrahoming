'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import type { UsageKind } from '@/lib/usage';

/** 추적 거부(DNT·GPC)면 아무것도 보내지 않는다 */
const optedOut = () => {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.doNotTrack === '1' || n.globalPrivacyControl === true;
};
/** 한 번 연 화면에서 오류는 5번까지만, 같은 오류는 한 번만 */
const sentErrors = new Set<string>();

/** 화면·도구 열람이나 화면 오류 한 번을 날짜별 합계에 더한다 (입력값은 보내지 않는다) */
export function track(kind: UsageKind, label: string) {
  try {
    if (typeof window === 'undefined' || optedOut()) return;
    if (kind === 'error') {
      if (sentErrors.has(label) || sentErrors.size >= 5) return;
      sentErrors.add(label);
    }
    const body = JSON.stringify({ kind, page: window.location.pathname, label: label.slice(0, 300) });
    if (navigator.sendBeacon?.('/api/usage', new Blob([body], { type: 'application/json' }))) return;
    void fetch('/api/usage', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } }).catch(() => {});
  } catch {
    /* 집계는 실패해도 화면에 영향이 없게 */
  }
}

/** 화면 열람과 잡히지 않은 오류를 센다 (레이아웃에 한 번) */
export function UsageTracker() {
  const path = usePathname();
  useEffect(() => {
    track('view', 'page');
  }, [path]);
  useEffect(() => {
    const onError = (e: ErrorEvent) => track('error', `${e.message}`);
    const onReject = (e: PromiseRejectionEvent) => track('error', `promise: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`);
    // 아직 알리기만 하는 규칙(next.config.ts)에 걸린 곳: 주소는 호스트까지만
    const onCsp = (e: SecurityPolicyViolationEvent) => {
      let from = e.blockedURI;
      try {
        from = new URL(from).host || from;
      } catch {
        /* inline, eval 같은 이름은 그대로 */
      }
      track('error', `csp: ${e.effectiveDirective} ${from}`);
    };
    document.addEventListener('securitypolicyviolation', onCsp);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => {
      document.removeEventListener('securitypolicyviolation', onCsp);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onReject);
    };
  }, []);
  return null;
}
