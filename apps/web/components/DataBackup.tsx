'use client';

import { todayKst } from '@/lib/today';
import { useEffect, useRef, useState } from 'react';
import { TRANSFER_HASH, TRANSFER_HOURS, TRANSFER_MAX_CHARS, seal, unseal } from '@/lib/transfer';
import { Account } from './Account';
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
  'homeready.savingsMode.v1',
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
  'homeready.mapBasis.v1',
  'homeready.buyinvest.v1',
  'homeready.decide.shared.v1',
  'homeready.tools.v1',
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
    // 저장은 모두 JSON이다. 글자 값(예: 지도 종류 "villa")도 따옴표까지 되돌려야 화면이 읽는다
    if (v !== undefined && v !== null) out[k] = JSON.stringify(v);
  }
  // 비운 칸이 없으면 빈칸 목록은 저장되지 않아 백업에도 없다. 이 기기의 목록이 남으면 가져온 값이 빈칸으로 보인다
  if (out['homeready.calculator.v2']) out['homeready.blank.v1'] ??= '[]';
  return Object.keys(out).length ? out : null;
}

const NO_ROOM = '이 브라우저에 저장할 공간이 모자라 가져오지 못했어요. 원래 내용은 그대로예요.';
/**
 * 이 기기의 내용을 받은 내용으로 통째로 바꾼다. 하나라도 실패하면 원래대로 되돌린다 (일부만 바뀐 채 남지 않게).
 * 손대지 않은 값은 저장하지 않아 백업에도 없으므로, 없는 것은 이 기기 값을 지운다 (두면 두 기기 값이 섞여 결과가 달라진다)
 */
function restore(data: Record<string, string>): boolean {
  const before = STORAGE_KEYS.map((k) => [k, localStorage.getItem(k)] as const);
  try {
    for (const [k] of before) if (!(k in data)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    return true;
  } catch {
    // 먼저 다 비워야 원래 값이 들어갈 자리가 난다
    for (const [k] of before) localStorage.removeItem(k);
    for (const [k, v] of before) if (v !== null) localStorage.setItem(k, v);
    return false;
  }
}

export function DataBackup() {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  // 다른 기기로 옮기는 링크 (만든 뒤 보여 준다)
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  const makeLink = async () => {
    setBusy(true);
    setLink('');
    try {
      const { data, key } = await seal(JSON.stringify(makeBackup()));
      if (data.length > TRANSFER_MAX_CHARS) throw new Error('too_big');
      const r = await fetch('/api/transfer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
      if (!r.ok) throw new Error(String(r.status));
      const { id } = (await r.json()) as { id: string };
      setLink(`${window.location.origin}/#t=${id}.${key}`);
      setMsg('');
    } catch (e) {
      setMsg(e instanceof Error && e.message === 'too_big' ? '저장된 내용이 많아 링크로 옮길 수 없어요. 파일로 내보내 주세요.' : '지금은 링크로 옮길 수 없어요. 파일로 내보내 주세요.');
    } finally {
      setBusy(false);
    }
  };

  // 다른 기기에서 만든 링크(/#t=…)로 열었으면 받아서 가져온다
  useEffect(() => {
    const fail = (text: string) => {
      setMsg(text);
      document.getElementById('my-data')?.scrollIntoView({ block: 'center' });
    };
    const WRONG = '옮기기 링크가 만료됐거나 잘못됐어요. 보낸 기기에서 다시 만들어 주세요.';
    const receive = async (hash: string) => {
      if (!hash.startsWith('#t=')) return;
      // 키가 주소에 남지 않게 먼저 지운다
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      const m = hash.match(TRANSFER_HASH);
      if (!m) return fail('옮기기 링크의 일부가 빠졌어요. 링크 전체를 다시 복사해 여세요.');
      const r = await fetch(`/api/transfer?id=${m[1]}`).catch(() => null);
      // 연결·서버 문제면 링크는 아직 쓸 수 있다
      if (!r || (!r.ok && r.status !== 404)) return fail('지금은 옮긴 데이터를 받을 수 없어요. 잠시 뒤 같은 링크를 다시 여세요.');
      try {
        if (!r.ok) throw new Error(String(r.status));
        const data = readBackup(await unseal(((await r.json()) as { data: string }).data, m[2]!));
        if (!data) throw new Error('bad');
        if (!window.confirm('이 기기에 저장된 내용을 지우고 다른 기기에서 옮긴 데이터로 바꿀까요?')) return;
        if (!restore(data)) {
          setMsg(NO_ROOM);
          return;
        }
        window.location.reload();
      } catch {
        fail(WRONG);
      }
    };
    // 주소 지우기가 화면 전환 뒤에야 끝나기도 해서, 지금 주소가 아니라 이벤트에 실려 온 주소를 본다
    const onHash = (e: HashChangeEvent) => void receive(new URL(e.newURL).hash);
    void receive(window.location.hash);
    // 이미 열어 둔 계산기의 주소 칸에 링크를 붙여 넣으면 화면은 그대로고 #만 바뀐다
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(makeBackup(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `terrahoming-${todayKst()}.json`;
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
    if (!window.confirm('지금 이 기기에 저장된 내용을 지우고 파일 내용으로 바꿀까요?')) return;
    if (!restore(data)) {
      setMsg(NO_ROOM);
      return;
    }
    window.location.reload();
  };

  const clearAll = () => {
    if (!window.confirm('이 기기에 저장된 조건, 비교 목록, 체크리스트, 진행 기록, 관심 단지를 모두 지울까요?')) return;
    for (const k of STORAGE_KEYS) localStorage.removeItem(k);
    window.location.reload();
  };

  // 링크처럼 보이던 밑줄 글자 대신 테두리 버튼으로 묶는다. 지우기는 따로 떼어 붉게
  const btn = 'min-h-11 rounded-lg border border-line px-3 text-sm hover:bg-panel disabled:opacity-60';
  return (
    <footer id="my-data" className="mt-8 grid gap-3 border-t border-line pt-5 print:hidden">
      <div className="grid gap-1">
        <span className="flex items-center gap-0.5 text-sm font-bold">
          내 데이터
          <Help term="내 데이터">입력한 조건과 기록은 서버로 보내지 않고 이 브라우저에만 저장돼요. 어떤 화면·도구를 열었는지와 화면 오류만 쿠키 없이 날짜별 합계로 세요(브라우저에서 추적 거부를 켜면 세지 않아요). 다른 기기로는 '링크로 옮기기'(브라우저에서 암호화해 서버는 읽을 수 없는 채로 {TRANSFER_HOURS}시간 맡아요)나 파일로 옮겨요.</Help>
        </span>
        <Account />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void makeLink()} disabled={busy} className={btn}>링크로 옮기기</button>
        <button type="button" onClick={exportFile} className={btn}>내보내기</button>
        <button type="button" onClick={() => file.current?.click()} className={btn}>가져오기</button>
        <button type="button" onClick={clearAll} className="min-h-11 px-2 text-sm text-brick underline underline-offset-4">모두 지우기</button>
      </div>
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
      <span role="status" className="text-sm text-mute empty:hidden">{msg}</span>
      {link && (
        <div className="w-full rounded-lg border border-line bg-panel p-3">
          <label htmlFor="transfer-link" className="text-sm font-bold">다른 기기에서 {TRANSFER_HOURS}시간 안에 이 링크를 여세요</label>
          <div className="mt-1 flex gap-2">
            <input id="transfer-link" readOnly value={link} onFocus={(e) => e.target.select()} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-stone px-2 text-[13px]" />
            <button
              type="button"
              onClick={() => {
                const done = () => setMsg('링크를 복사했어요.');
                if (navigator.share) void navigator.share({ title: '테라호밍 내 데이터', url: link }).catch(() => {});
                else void navigator.clipboard?.writeText(link).then(done, () => {});
              }}
              className="min-h-11 flex-none rounded-lg border border-ink px-3 text-sm font-bold"
            >
              {typeof navigator !== 'undefined' && 'share' in navigator ? '보내기' : '복사'}
            </button>
          </div>
          <p className="mt-1 text-[13px] text-mute">링크를 가진 사람은 누구나 열 수 있으니 나에게만 보내세요.</p>
        </div>
      )}
    </footer>
  );
}
