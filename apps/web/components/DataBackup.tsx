'use client';

import { useRef, useState } from 'react';
import { Help } from './ui';

/** 이 기기에 저장하는 값들. 버전이 바뀌면 여기도 바꾼다 */
export const STORAGE_KEYS = [
  'homeready.calculator.v2',
  'homeready.blank.v1',
  'homeready.scenarios.v1',
  'homeready.checklist.v1',
  'homeready.progress.v1',
  'homeready.watch.v1',
  'homeready.market.v1',
  'homeready.subscription.v1',
  'homeready.holding.v1',
  'homeready.savingsTarget.v1',
  'homeready.budget.v1',
  'homeready.visits.v1',
  'homeready.offers.v1',
  'homeready.fundingPlan.v1',
  'homeready.presale.watch.v1',
  'homeready.apt.watch.v1',
  // 지도 필터 (모두 지우기에 같이 지운다)
  'homeready.presale.filter.v1',
  'homeready.presale.showDone.v1',
  'homeready.map.built.v1',
  'homeready.map.filter.v1',
  'homeready.map.onlyFits.v1',
  'homeready.map.type.v1',
  'homeready.map.gu.v1',
  'homeready.map.mode.v1',
] as const;

interface Backup {
  app: 'homeready';
  version: 1;
  exportedAt: string;
  data: Record<string, unknown>;
}

export function makeBackup(): Backup {
  const data: Record<string, unknown> = {};
  for (const k of STORAGE_KEYS) {
    const v = localStorage.getItem(k);
    if (v === null) continue;
    try {
      data[k] = JSON.parse(v);
    } catch {
      data[k] = v;
    }
  }
  return { app: 'homeready', version: 1, exportedAt: new Date().toISOString(), data };
}

/** 받은 파일을 검사해서 아는 키만 돌려준다. 형식이 틀리면 null */
export function readBackup(text: string): Record<string, string> | null {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return null;
  }
  if (!b || typeof b !== 'object' || (b as Backup).app !== 'homeready' || typeof (b as Backup).data !== 'object' || !(b as Backup).data) return null;
  const out: Record<string, string> = {};
  for (const k of STORAGE_KEYS) {
    const v = (b as Backup).data[k];
    if (v !== undefined) out[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return Object.keys(out).length ? out : null;
}

export function DataBackup() {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(makeBackup(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `terrahoming-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setMsg('파일로 저장했어요.');
  };

  const importFile = async (f: File) => {
    const data = readBackup(await f.text());
    if (!data) {
      setMsg('테라호밍(홈레디)에서 내보낸 파일이 아니에요.');
      return;
    }
    if (!window.confirm('지금 이 기기에 저장된 내용을 파일 내용으로 바꿀까요?')) return;
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    window.location.reload();
  };

  const clearAll = () => {
    if (!window.confirm('이 기기에 저장된 조건, 비교 목록, 체크리스트, 진행 기록, 관심 단지를 모두 지울까요?')) return;
    for (const k of STORAGE_KEYS) localStorage.removeItem(k);
    window.location.reload();
  };

  const btn = 'min-h-11 px-2 text-sm text-mute underline underline-offset-4 hover:text-ink';
  return (
    <footer className="mt-8 flex flex-wrap items-center gap-x-2 border-t border-line pt-4 print:hidden">
      <span className="flex items-center gap-0.5 text-sm text-mute">
        내 데이터
        <Help term="내 데이터">입력한 조건과 기록은 서버로 보내지 않고 이 브라우저에만 저장돼요. 어떤 화면·도구를 열었는지와 화면 오류만 쿠키 없이 날짜별 합계로 세요(브라우저에서 추적 거부를 켜면 세지 않아요). 다른 기기로 옮길 때 파일로 내보내고 가져오세요.</Help>
      </span>
      <button type="button" onClick={exportFile} className={btn}>내보내기</button>
      <button type="button" onClick={() => file.current?.click()} className={btn}>가져오기</button>
      <button type="button" onClick={clearAll} className={btn}>모두 지우기</button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="백업 파일 고르기"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFile(f);
          e.target.value = '';
        }}
      />
      <span role="status" className="text-sm text-mute">{msg}</span>
    </footer>
  );
}
