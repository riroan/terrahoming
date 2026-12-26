import type { RowDataPacket } from 'mysql2/promise';
import type { NextRequest } from 'next/server';
import { grossFromNet, payrollRulesOn } from '@terrahoming/engine';
import { currentUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { allow } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
const noStore = { 'cache-control': 'no-store' };
const man = (won: number) => Math.round(won / 10_000);

interface Summary {
  cashKrw: number;
  savingsKrw: number;
  investmentKrw: number;
  monthlyIncomeKrw: number | null;
  incomeMonths: number;
  loans: Array<{ name: string; balanceKrw: number; interestRatePct: number }>;
}

/**
 * moneger(같은 Google 로그인)에서 내 자산을 불러온다. 금액은 만원.
 * 서버끼리만 부른다: 클러스터 안 주소(MONEGER_URL)와 공유 비밀값(MONEGER_TOKEN). 불러온 값은 저장하지 않는다
 */
export async function GET(req: NextRequest) {
  const url = process.env.MONEGER_URL;
  const token = process.env.MONEGER_TOKEN;
  if (!url || !token) return Response.json({ error: 'off' }, { status: 404, headers: noStore });
  const user = await currentUser(req).catch(() => null);
  if (!user) return Response.json({ error: 'login_required' }, { status: 401, headers: noStore });
  if (!allow('moneger', `u${user.id}`, 30, 600_000)) return Response.json({ error: 'too_many' }, { status: 429, headers: noStore });
  try {
    const [row] = await query<RowDataPacket>('SELECT google_sub FROM users WHERE id = ?', [user.id]);
    if (!row) return Response.json({ error: 'login_required' }, { status: 401, headers: noStore });
    const res = await fetch(`${url}/api/internal/summary?sub=${encodeURIComponent(row.google_sub)}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
      // 비밀값을 다른 주소로 들고 가지 않게
      redirect: 'error',
    });
    if (res.status === 404) return Response.json({ error: 'not_linked' }, { status: 404, headers: noStore });
    if (!res.ok) throw new Error(`moneger ${res.status}`);
    const s = (await res.json()) as Summary;
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    if (!num(s.cashKrw) || !num(s.savingsKrw) || !num(s.investmentKrw) || !Array.isArray(s.loans) || !s.loans.every((l) => num(l.balanceKrw) && num(l.interestRatePct)))
      throw new Error('moneger 응답 모양이 달라요');
    const loanBalance = s.loans.reduce((a, l) => a + l.balanceKrw, 0);
    return Response.json(
      {
        cash: man(s.cashKrw + s.savingsKrw + s.investmentKrw),
        parts: { cash: man(s.cashKrw), savings: man(s.savingsKrw), investment: man(s.investmentKrw) },
        // moneger 월 수입은 세후(통장에 들어온 돈)라 세전 연봉으로 거꾸로 어림한다
        annualIncome: s.monthlyIncomeKrw == null ? null : grossFromNet(s.monthlyIncomeKrw / 10_000, payrollRulesOn()),
        // 맞벌이면 화면에서 두 사람 몫으로 다시 어림한다
        monthlyNet: s.monthlyIncomeKrw == null ? null : s.monthlyIncomeKrw / 10_000,
        incomeMonths: s.incomeMonths,
        loans: s.loans.length,
        creditBalance: man(loanBalance),
        // 잔액으로 가중한 평균 금리
        creditRatePct: loanBalance > 0 ? Math.round((s.loans.reduce((a, l) => a + l.balanceKrw * l.interestRatePct, 0) / loanBalance) * 100) / 100 : 0,
      },
      { headers: noStore },
    );
  } catch (err) {
    console.warn('[moneger] 불러오기 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'failed' }, { status: 502, headers: noStore });
  }
}
