/**
 * 국토교통부 아파트 매매 실거래가 (공공데이터포털 RTMSDataSvcAptTrade) 응답 해석과 통계.
 * 네트워크 호출은 웹 서버가 하고, 여기서는 받은 XML 문자열만 다룬다.
 */

/** 시군구 코드 (실거래가 API의 LAWD_CD). 화성시 동탄구는 2026.2.1 신설 (만세구 41591·효행구 41593·병점구 41595·동탄구 41597) */
export const LAWD_CODES: Record<string, string> = {
  // 서울
  종로구: '11110', 중구: '11140', 용산구: '11170', 성동구: '11200', 광진구: '11215', 동대문구: '11230', 중랑구: '11260',
  성북구: '11290', 강북구: '11305', 도봉구: '11320', 노원구: '11350', 은평구: '11380', 서대문구: '11410', 마포구: '11440',
  양천구: '11470', 강서구: '11500', 구로구: '11530', 금천구: '11545', 영등포구: '11560', 동작구: '11590', 관악구: '11620',
  서초구: '11650', 강남구: '11680', 송파구: '11710', 강동구: '11740',
  // 경기 규제지역
  '수원시 장안구': '41111', '수원시 팔달구': '41115', '수원시 영통구': '41117', '성남시 수정구': '41131', '성남시 중원구': '41133',
  '성남시 분당구': '41135', '안양시 동안구': '41173', 광명시: '41210', 과천시: '41290', 구리시: '41310', 의왕시: '41430',
  하남시: '41450', '용인시 기흥구': '41463', '용인시 수지구': '41465', '화성시 동탄구': '41597',
};

export interface Trade {
  aptName: string;
  dong: string;
  jibun: string;
  /** 전용면적 ㎡ */
  areaM2: number;
  floor: number;
  /** 거래금액 (만원) */
  price: number;
  /** YYYY-MM-DD */
  date: string;
  buildYear: number;
}

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`));
  return m ? m[1]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : '';
};

/** 여러 이름 중 처음 값이 있는 태그 (예전 API는 한글 태그를 썼다) */
const pick = (xml: string, names: string[]) => {
  for (const n of names) {
    const v = tag(xml, n);
    if (v) return v;
  }
  return '';
};
const F = {
  // 연립다세대는 건물명이 mhouseNm(예전 한글 태그 연립다세대)
  aptName: ['aptNm', 'mhouseNm', '아파트', '연립다세대'],
  dong: ['umdNm', '법정동'],
  jibun: ['jibun', '지번'],
  area: ['excluUseAr', '전용면적'],
  floor: ['floor', '층'],
  amount: ['dealAmount', '거래금액'],
  year: ['dealYear', '년'],
  month: ['dealMonth', '월'],
  day: ['dealDay', '일'],
  buildYear: ['buildYear', '건축년도'],
  cancel: ['cdealType', '해제여부'],
  dealing: ['dealingGbn', '거래유형'],
  contract: ['contractType', '계약구분'],
  deposit: ['deposit', '보증금액'],
  rent: ['monthlyRent', '월세금액'],
};
const dateOf = (it: string) => `${pick(it, F.year)}-${pick(it, F.month).padStart(2, '0')}-${pick(it, F.day).padStart(2, '0')}`;

export interface ParsedTrades {
  ok: boolean;
  /** 오류 코드·메시지 (ok가 false일 때) */
  error?: string;
  totalCount: number;
  trades: Trade[];
  /** 뺀 직거래 수 (가족 간 저가 거래가 시세를 끌어내리지 않게) */
  direct?: number;
}

/** API 응답 XML → 거래 목록. 해제(취소)된 거래와 직거래는 뺀다. */
/** 정상 응답 틀(<response>나 resultCode)이 없으면 오류로 본다 (점검 안내 HTML 등) */
const notEnvelope = (xml: string) => !/<response[\s>]/.test(xml) && !/<resultCode>/.test(xml);

export function parseTradesXml(xml: string): ParsedTrades {
  if (notEnvelope(xml) && !/returnAuthMsg/.test(xml)) return { ok: false, error: `알 수 없는 응답: ${xml.slice(0, 80)}`, totalCount: 0, trades: [] };
  const code = tag(xml, 'resultCode');
  if (code && code !== '00' && code !== '000') return { ok: false, error: `${code} ${tag(xml, 'resultMsg')}`.trim(), totalCount: 0, trades: [] };
  // 공공데이터포털 게이트웨이 오류 (키 미등록 등)
  const gw = tag(xml, 'returnAuthMsg');
  if (gw) return { ok: false, error: gw, totalCount: 0, trades: [] };

  const trades: Trade[] = [];
  let direct = 0;
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1]!;
    if (pick(it, F.cancel) === 'O') continue; // 해제된 거래
    // 직거래는 가족 간 저가 거래가 섞여 시세를 왜곡한다 (중개거래만 쓴다)
    if (pick(it, F.dealing) === '직거래') {
      direct++;
      continue;
    }
    const price = Number(pick(it, F.amount).replace(/,/g, ''));
    const areaM2 = Number(pick(it, F.area));
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(areaM2) || areaM2 <= 0) continue;
    trades.push({
      aptName: pick(it, F.aptName),
      dong: pick(it, F.dong),
      jibun: pick(it, F.jibun),
      areaM2,
      floor: Number(pick(it, F.floor)) || 0,
      price,
      date: dateOf(it),
      buildYear: Number(pick(it, F.buildYear)) || 0,
    });
  }
  return { ok: true, totalCount: Number(tag(xml, 'totalCount')) || trades.length, trades, direct };
}

/** 1평 = 3.3058㎡ */
export const PYEONG_M2 = 3.3058;

export type AreaBand = 'small' | 'mid' | 'large';
export const AREA_BANDS: Record<AreaBand, { label: string; short: string; min: number; max: number }> = {
  small: { label: '60㎡ 이하 (24평형 이하)', short: '60㎡ 이하', min: 0, max: 60 },
  mid: { label: '60~85㎡ (25~34평형)', short: '60~85㎡', min: 60, max: 85 },
  large: { label: '85㎡ 초과', short: '85㎡ 초과', min: 85, max: Infinity },
};
export const bandOf = (areaM2: number): AreaBand => (areaM2 <= 60 ? 'small' : areaM2 <= 85 ? 'mid' : 'large');

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
}

export interface MarketSummary {
  count: number;
  /** 평당 중앙값 (만원/평, 전용면적 기준) */
  medianPerPyeong: number;
  bands: Record<AreaBand, { count: number; median: number }>;
  /** 월별 평당 중앙값 (오래된 달부터) */
  monthly: Array<{ month: string; count: number; medianPerPyeong: number }>;
  /** 최근 거래 (최신순) */
  recent: Trade[];
  /** 매매가 분포. 맨 앞 칸은 start 미만, 맨 뒤 칸은 그 이상을 함께 센다 */
  hist?: PriceHistogram;
}

export interface PriceHistogram {
  /** 첫 칸 시작 (만원) */
  start: number;
  /** 칸 너비 (만원) */
  step: number;
  counts: number[];
  /** 가장 비싼 거래 (맨 뒤 칸의 끝) */
  max: number;
}

const HIST_STEPS = [1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000];

/** 5~95% 범위를 반듯한 너비(1천만·2천만·5천만·1억…)의 칸 maxBins개 이하로 나눈다 */
export function priceHistogram(prices: number[], maxBins = 10): PriceHistogram | undefined {
  const xs = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (xs.length < 5) return undefined;
  const at = (q: number) => xs[Math.min(xs.length - 1, Math.floor(q * (xs.length - 1)))]!;
  const lo = at(0.05);
  const hi = at(0.95);
  const step = HIST_STEPS.find((s) => Math.floor(hi / s) - Math.floor(lo / s) + 1 <= maxBins) ?? HIST_STEPS[HIST_STEPS.length - 1]!;
  const start = Math.floor(lo / step) * step;
  const n = Math.max(1, Math.floor((hi - start) / step) + 1);
  const counts = new Array<number>(n).fill(0);
  for (const p of xs) counts[Math.min(n - 1, Math.max(0, Math.floor((p - start) / step)))]!++;
  return { start, step, counts, max: xs[xs.length - 1]! };
}

export function summarizeTrades(trades: Trade[], recentLimit = 20): MarketSummary {
  const perPyeong = (t: Trade) => t.price / (t.areaM2 / PYEONG_M2);
  const bands = { small: [] as number[], mid: [] as number[], large: [] as number[] };
  const byMonth = new Map<string, number[]>();
  for (const t of trades) {
    bands[bandOf(t.areaM2)].push(t.price);
    const m = t.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(perPyeong(t));
  }
  return {
    count: trades.length,
    medianPerPyeong: median(trades.map(perPyeong)),
    bands: {
      small: { count: bands.small.length, median: median(bands.small) },
      mid: { count: bands.mid.length, median: median(bands.mid) },
      large: { count: bands.large.length, median: median(bands.large) },
    },
    monthly: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, xs]) => ({ month, count: xs.length, medianPerPyeong: median(xs) })),
    recent: [...trades].sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price).slice(0, recentLimit),
    hist: priceHistogram(trades.map((t) => t.price)),
  };
}

/** 오늘 기준 최근 n개월의 계약년월(YYYYMM), 이번 달 포함, 오래된 달부터 */
export function recentDealMonths(n: number, today = new Date()): string[] {
  // 한국 시간 기준 달 (서버는 보통 UTC)
  const kst = new Date(today.getTime() + 9 * 3600_000);
  const y = kst.getUTCFullYear();
  const m = kst.getUTCMonth();
  const out: string[] = [];
  for (let i = Math.round(n) - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/** 정렬한 값의 분위수 (steps=20이면 0%, 5%, …, 100% 21개). 선형 보간 */
export function quantiles(xs: number[], steps = 20): number[] {
  if (xs.length === 0) return [];
  const s = [...xs].sort((a, b) => a - b);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const pos = (i / steps) * (s.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
  });
}

/** 분위수 목록으로 price 이하 거래의 비율(0~1)을 추정한다 */
export function shareAtOrBelow(q: number[], price: number): number {
  if (q.length < 2) return 0;
  if (price < q[0]!) return 0;
  if (price >= q[q.length - 1]!) return 1;
  const steps = q.length - 1;
  for (let i = 1; i <= steps; i++) {
    if (price < q[i]!) {
      const span = q[i]! - q[i - 1]!;
      const frac = span > 0 ? (price - q[i - 1]!) / span : 0;
      return (i - 1 + frac) / steps;
    }
  }
  return 1;
}

/** 지도 한 칸(시군구)에 필요한 요약 */
export interface DistrictOverview {
  code: string;
  count: number;
  medianPerPyeong: number;
  /** 전용 60~85㎡ 중앙값 (없으면 0) */
  medianMid: number;
  /** 매매가 분위수 (5% 간격) */
  q: number[];
  /** 면적대별 같은 요약 (지도에서 면적을 골랐을 때) */
  bands?: Record<AreaBand, { count: number; medianPerPyeong: number; q: number[] }>;
  /** 전세 (전월세 자료를 받았을 때만) */
  jeonse?: { count: number; median: number; bands: Record<AreaBand, { count: number; median: number }>; ratio: number; pairs: number };
  /** 가격 변화: 같은 단지·면적의 첫 달 대비 그 뒤 달 중앙값 변화율의 중앙값 (pairs = 비교한 단지·면적 수) */
  change?: { pct: number; pairs: number };
}

/**
 * 같은 단지·면적끼리 첫 달과 그 뒤 달의 중앙값을 비교해 변화율의 중앙값을 낸다.
 * 비싼 단지 거래가 몰린 달에 값이 튀는 것(구성 효과)을 줄이려는 것. 달이 하나뿐이면 undefined.
 */
export function pairedChange(trades: Trade[]): { pct: number; pairs: number } | undefined {
  const months = [...new Set(trades.map((t) => t.date.slice(0, 7)))].sort();
  if (months.length < 2) return undefined;
  const first = months[0]!;
  const early = new Map<string, number[]>();
  const late = new Map<string, number[]>();
  for (const t of trades) {
    const k = `${t.dong}|${t.aptName}|${t.buildYear}|${Math.floor(t.areaM2)}`;
    const m = t.date.slice(0, 7) === first ? early : late;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(t.price);
  }
  const ratios: number[] = [];
  for (const [k, xs] of early) {
    const ys = late.get(k);
    if (ys) ratios.push(median(ys) / median(xs) - 1);
  }
  return ratios.length ? { pct: median(ratios), pairs: ratios.length } : undefined;
}

export function districtOverview(code: string, trades: Trade[], rents?: Rent[] | null): DistrictOverview {
  const s = summarizeTrades(trades, 0);
  const band = (b: AreaBand) => {
    const ts = trades.filter((t) => bandOf(t.areaM2) === b);
    return { count: ts.length, medianPerPyeong: Math.round(summarizeTrades(ts, 0).medianPerPyeong), q: quantiles(ts.map((t) => t.price)).map(Math.round) };
  };
  return {
    code,
    count: s.count,
    medianPerPyeong: Math.round(s.medianPerPyeong),
    medianMid: Math.round(s.bands.mid.median),
    q: quantiles(trades.map((t) => t.price)).map(Math.round),
    bands: { small: band('small'), mid: band('mid'), large: band('large') },
    ...(rents ? { jeonse: jeonseOverview(rents, trades) } : {}),
    ...(pairedChange(trades) ? { change: pairedChange(trades) } : {}),
  };
}

function jeonseOverview(rents: Rent[], trades: Trade[]): NonNullable<DistrictOverview['jeonse']> {
  const j = summarizeJeonse(rents, trades, 0);
  const deposits = rents.filter((r) => r.monthlyRent === 0 && !r.renewal).map((r) => r.deposit);
  return { count: j.count, median: Math.round(median(deposits)), bands: j.bands, ratio: j.ratio, pairs: j.pairs };
}

/** 단지 하나의 거래 (가벼운 형태: [날짜, 전용㎡, 층, 금액]) */
export type ComplexTrade = [date: string, areaM2: number, floor: number, price: number];

export interface Complex {
  aptName: string;
  dong: string;
  buildYear: number;
  count: number;
  /** 최근 거래 (최신순) */
  trades: ComplexTrade[];
}

/** 같은 동·단지명·건축년도를 한 단지로 묶는다. 거래가 많은 순 */
export function groupByComplex(trades: Trade[]): Complex[] {
  const map = new Map<string, Complex>();
  for (const t of trades) {
    const k = `${t.dong}|${t.aptName}|${t.buildYear}`;
    let c = map.get(k);
    if (!c) map.set(k, (c = { aptName: t.aptName, dong: t.dong, buildYear: t.buildYear, count: 0, trades: [] }));
    c.count++;
    c.trades.push([t.date, t.areaM2, t.floor, t.price]);
  }
  const out = [...map.values()];
  for (const c of out) c.trades.sort((a, b) => b[0].localeCompare(a[0]) || b[3] - a[3]);
  return out.sort((a, b) => b.count - a.count || a.aptName.localeCompare(b.aptName, 'ko'));
}

/** 기준가: 최근 3개월부터 보고, 거래가 5건 미만이면 한 달씩 넓힌다 (최대 12개월) */
export const BASE_PRICE_WINDOW = { startMonths: 3, maxMonths: 12, minSamples: 5 };

/** today(한국 날짜)로부터 n개월 전 같은 날 (YYYY-MM-DD). 서버는 보통 UTC라 그냥 세면 0~9시에 하루 밀린다 */
const monthsAgo = (today: Date, n: number) => {
  const kst = new Date(today.getTime() + 9 * 3600_000);
  const [y, m] = [kst.getUTCFullYear(), kst.getUTCMonth() - n];
  // 그 달에 없는 날이면(5월 31일의 3개월 전 = 2월 31일) 다음 달로 넘어가지 않게 말일로
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(kst.getUTCDate(), last))).toISOString().slice(0, 10);
};

/**
 * 기준가: 최근 거래부터 기간을 넓혀 가며 표본이 minSamples건 이상이 되는 가장 짧은 기간의 중앙값.
 * 최대 기간까지 넓혀도 모자라면 thin = true (그 기간 안의 거래로 낸 값)
 */
export function basePrice(ts: ComplexTrade[], today = new Date(), w = BASE_PRICE_WINDOW): { median: number; samples: number; windowMonths: number; thin: boolean } {
  let inWin: ComplexTrade[] = [];
  for (let m = w.startMonths; m <= w.maxMonths; m++) {
    const from = monthsAgo(today, m);
    inWin = ts.filter((t) => t[0] >= from);
    if (inWin.length >= w.minSamples) return { median: median(inWin.map((t) => t[3])), samples: inWin.length, windowMonths: m, thin: false };
  }
  // 받은 자료가 최대 기간보다 짧거나 그 안의 거래가 없으면 가진 거래 전부로
  const use = inWin.length ? inWin : ts;
  return { median: median(use.map((t) => t[3])), samples: use.length, windowMonths: w.maxMonths, thin: true };
}

/**
 * 단지 안에서 전용면적(소수점 버림)별로 묶은 요약, 넓이 순.
 * median은 기준가(basePrice: 최근 3개월부터, 표본 5건이 될 때까지 넓힌 기간), count는 받은 거래 전부
 */
export function complexAreas(c: Complex, today = new Date()): Array<{ areaM2: number; count: number; median: number; samples: number; windowMonths: number; thin: boolean; last: ComplexTrade }> {
  const by = new Map<number, ComplexTrade[]>();
  for (const t of c.trades) {
    const a = Math.floor(t[1]);
    if (!by.has(a)) by.set(a, []);
    by.get(a)!.push(t);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a - b)
    .map(([areaM2, ts]) => ({ areaM2, count: ts.length, ...basePrice(ts, today), last: ts[0]! }));
}

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/**
 * 단지 찾는 말을 나눈다. all: 붙여 쓴 전체, words: 띄어 쓴 낱말들.
 * 실거래 단지명에는 보통 '아파트'가 없어 끝에 붙은 '아파트'는 뗀다 ('은마아파트' → '은마')
 */
export function searchWords(q: string): { all: string; words: string[] } {
  const words = q.toLowerCase().split(/\s+/).map((w) => w.replace(/(.)아파트$/, '$1')).filter(Boolean);
  const kept = words.length > 1 ? words.filter((w) => w !== '아파트') : words;
  return { all: kept.join(''), words: kept };
}

/**
 * 붙여 쓴 전체가 단지명이나 동 이름에 있거나, 띄어 쓴 낱말이 모두 단지명·동·구 이름 중 어디든 있으면 맞다 ('대치 은마', '강남 래미안').
 * 구 이름은 낱말이 둘 이상일 때만 본다 ('강남' 하나로 강남구 단지가 모두 나오지 않게)
 */
function matchesSearch({ all, words }: ReturnType<typeof searchWords>, name: string, dong: string, place = ''): boolean {
  const [n, d, p] = [squash(name), squash(dong), squash(place)];
  if (n.includes(all) || d.includes(all)) return true;
  return words.length > 1 && words.every((w) => n.includes(w) || d.includes(w) || p.includes(w));
}

/** 단지명 검색: 공백 무시, 부분 일치 */
export function matchComplex(c: Complex, q: string): boolean {
  return matchesSearch(searchWords(q), c.aptName, c.dong);
}

/** 아파트 전월세 실거래 (RTMSDataSvcAptRent) */
export interface Rent {
  aptName: string;
  dong: string;
  areaM2: number;
  floor: number;
  /** 보증금 (만원) */
  deposit: number;
  /** 월세 (만원, 전세는 0) */
  monthlyRent: number;
  date: string;
  buildYear: number;
  /** 지번 (빌라는 같은 이름 건물이 많아 구분에 쓴다) */
  jibun?: string;
  /** 갱신 계약 (5% 상한이 걸려 시세보다 낮다. 전세가율·중앙값에서 뺀다) */
  renewal?: boolean;
}

/**
 * 빌라(연립다세대)는 같은 동에 같은 이름 건물이 흔하고 이름이 빈 건물도 있어서
 * 이름에 지번을 붙여 건물마다 따로 묶이게 한다. 예: '현대빌라' + '123-4' → '현대빌라 (123-4)'
 */
export function withLotInName<T extends { aptName: string; jibun?: string }>(rows: T[]): T[] {
  return rows.map((x) => {
    const name = x.aptName.trim() || '이름 없는 빌라';
    const lot = x.jibun?.trim();
    return { ...x, aptName: lot ? `${name} (${lot})` : name };
  });
}

export function parseRentsXml(xml: string): { ok: boolean; error?: string; totalCount: number; rents: Rent[] } {
  if (notEnvelope(xml) && !/returnAuthMsg/.test(xml)) return { ok: false, error: `알 수 없는 응답: ${xml.slice(0, 80)}`, totalCount: 0, rents: [] };
  const code = tag(xml, 'resultCode');
  if (code && code !== '00' && code !== '000') return { ok: false, error: `${code} ${tag(xml, 'resultMsg')}`.trim(), totalCount: 0, rents: [] };
  const gw = tag(xml, 'returnAuthMsg');
  if (gw) return { ok: false, error: gw, totalCount: 0, rents: [] };
  const rents: Rent[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1]!;
    const deposit = Number(pick(it, F.deposit).replace(/,/g, ''));
    const monthlyRent = Number(pick(it, F.rent).replace(/,/g, '') || '0');
    const areaM2 = Number(pick(it, F.area));
    if (!Number.isFinite(deposit) || deposit <= 0 || !Number.isFinite(areaM2) || areaM2 <= 0 || !Number.isFinite(monthlyRent)) continue;
    rents.push({
      aptName: pick(it, F.aptName),
      dong: pick(it, F.dong),
      areaM2,
      floor: Number(pick(it, F.floor)) || 0,
      deposit,
      monthlyRent,
      date: dateOf(it),
      buildYear: Number(pick(it, F.buildYear)) || 0,
      ...(pick(it, F.jibun) ? { jibun: pick(it, F.jibun) } : {}),
      ...(pick(it, F.contract) === '갱신' ? { renewal: true } : {}),
    });
  }
  return { ok: true, totalCount: Number(tag(xml, 'totalCount')) || rents.length, rents };
}

const complexKey = (x: { dong: string; aptName: string; areaM2: number }) => `${x.dong}|${x.aptName}|${Math.floor(x.areaM2)}`;

export interface JeonseSummary {
  /** 전세 거래 수 (월세 제외) */
  count: number;
  bands: Record<AreaBand, { count: number; median: number }>;
  /**
   * 전세가율: 같은 단지·같은 전용면적에서 전세 중앙값 ÷ 매매 중앙값, 그 비율들의 중앙값.
   * 짝이 하나도 없으면 0
   */
  ratio: number;
  pairs: number;
  /** 단지·면적별 전세 중앙값 (키: 동|단지명|전용㎡ 버림) */
  byComplexArea: Record<string, number>;
  /**
   * 전월세 전환율 (연 %): 같은 단지·면적의 월세 계약에서 월세×12 ÷ (전세 중앙값 − 월세 보증금)의 중앙값.
   * 계산할 짝이 없으면 0
   */
  conversionPct?: number;
  conversionPairs?: number;
  /** 월세 (보증금·월세 각각 중앙값) */
  wolse?: {
    count: number;
    bands: Record<AreaBand, { count: number; deposit: number; monthly: number }>;
    /** 단지·면적별 (키는 byComplexArea와 같다) */
    byComplexArea: Record<string, { count: number; deposit: number; monthly: number }>;
  };
  /** 최근 전월세 거래 (최신순, 월세는 monthlyRent > 0, 갱신 계약 포함) */
  recent?: Rent[];
  /** 통계에서 뺀 갱신 계약 수 */
  renewals?: number;
}

export function summarizeJeonse(allRents: Rent[], trades: Trade[], recentLimit = 30): JeonseSummary {
  // 통계는 신규 계약만 (갱신은 5% 상한으로 시세보다 낮다). 계약 구분이 없는 예전 자료는 신규로 본다
  const rents = allRents.filter((r) => !r.renewal);
  const jeonse = rents.filter((r) => r.monthlyRent === 0);
  const bands = { small: [] as number[], mid: [] as number[], large: [] as number[] };
  const byKey = new Map<string, number[]>();
  for (const r of jeonse) {
    bands[bandOf(r.areaM2)].push(r.deposit);
    const k = complexKey(r);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(r.deposit);
  }
  const saleByKey = new Map<string, number[]>();
  for (const t of trades) {
    const k = complexKey(t);
    if (!saleByKey.has(k)) saleByKey.set(k, []);
    saleByKey.get(k)!.push(t.price);
  }
  const ratios: number[] = [];
  const byComplexArea: Record<string, number> = {};
  for (const [k, ds] of byKey) {
    const med = median(ds);
    byComplexArea[k] = med;
    const sale = saleByKey.get(k);
    if (sale?.length) ratios.push(med / median(sale));
  }
  const conv: number[] = [];
  for (const r of rents) {
    if (r.monthlyRent <= 0) continue;
    const j = byComplexArea[complexKey(r)];
    // 보증금이 전세의 90% 이상이면 차이가 작아 비율이 크게 튄다
    if (!j || r.deposit >= j * 0.9) continue;
    const pct = ((r.monthlyRent * 12) / (j - r.deposit)) * 100;
    if (pct >= 1 && pct <= 20) conv.push(pct);
  }
  const wolseRents = rents.filter((r) => r.monthlyRent > 0);
  const wb = { small: [] as Rent[], mid: [] as Rent[], large: [] as Rent[] };
  const wk = new Map<string, Rent[]>();
  for (const r of wolseRents) {
    wb[bandOf(r.areaM2)].push(r);
    const k = complexKey(r);
    if (!wk.has(k)) wk.set(k, []);
    wk.get(k)!.push(r);
  }
  const wsum = (rs: Rent[]) => ({ count: rs.length, deposit: median(rs.map((r) => r.deposit)), monthly: median(rs.map((r) => r.monthlyRent)) });
  const wolse = {
    count: wolseRents.length,
    bands: { small: wsum(wb.small), mid: wsum(wb.mid), large: wsum(wb.large) },
    byComplexArea: Object.fromEntries([...wk].map(([k, rs]) => [k, wsum(rs)])),
  };
  // 전세만·월세만 골라 봐도 최근 recentLimit건이 있게 종류마다도 센다
  const seen = { all: 0, jeonse: 0, wolse: 0 };
  const recent = [...allRents]
    .sort((a, b) => b.date.localeCompare(a.date) || b.deposit - a.deposit)
    .filter((r) => {
      const mine = ++seen[r.monthlyRent > 0 ? 'wolse' : 'jeonse'];
      return ++seen.all <= recentLimit || mine <= recentLimit;
    });
  return {
    wolse,
    recent,
    renewals: allRents.length - rents.length,
    conversionPct: conv.length ? Math.round(median(conv) * 10) / 10 : 0,
    conversionPairs: conv.length,
    count: jeonse.length,
    bands: {
      small: { count: bands.small.length, median: median(bands.small) },
      mid: { count: bands.mid.length, median: median(bands.mid) },
      large: { count: bands.large.length, median: median(bands.large) },
    },
    ratio: median(ratios),
    pairs: ratios.length,
    byComplexArea,
  };
}

export const jeonseKey = complexKey;

export interface ComplexAreaStat {
  /** 전용면적 (㎡, 소수점 버림) */
  areaM2: number;
  /** 매매 중앙값 (만원, 거래 없으면 null) */
  sale: number | null;
  saleCount: number;
  /** 전세 중앙값 (신규 계약만, 만원, 없으면 null) */
  jeonse: number | null;
  jeonseCount: number;
}

/** 한 단지의 전용면적별 매매·전세 중앙값 (단지 카드용). 갱신 계약과 월세는 뺀다. 면적 작은 순 */
export function complexAreaStats(trades: Trade[], rents: Rent[]): ComplexAreaStat[] {
  const by = new Map<number, { sale: number[]; jeonse: number[] }>();
  const at = (areaM2: number) => {
    const k = Math.floor(areaM2);
    if (!by.has(k)) by.set(k, { sale: [], jeonse: [] });
    return by.get(k)!;
  };
  for (const t of trades) at(t.areaM2).sale.push(t.price);
  for (const r of rents) if (!r.renewal && r.monthlyRent === 0) at(r.areaM2).jeonse.push(r.deposit);
  return [...by]
    .sort(([a], [b]) => a - b)
    .map(([areaM2, { sale, jeonse }]) => ({
      areaM2,
      sale: sale.length ? median(sale) : null,
      saleCount: sale.length,
      jeonse: jeonse.length ? median(jeonse) : null,
      jeonseCount: jeonse.length,
    }));
}

export interface AffordableUnit {
  complex: Complex;
  areaM2: number;
  count: number;
  median: number;
}

/**
 * 예산 안의 단지·면적: 중앙값이 maxPrice 이하이고 거래가 minCount건 이상.
 * 예산에 가까운(비싼) 순, 같은 단지는 가장 넓은 면적 하나만.
 */
/** ok: 가격 말고 더 볼 조건 (면적에 따라 세금이 달라 현금이 모자랄 수 있다) */
export function affordableUnits(complexes: Complex[], maxPrice: number, limit = 6, minCount = 2, ok: (price: number, areaM2: number) => boolean = () => true): AffordableUnit[] {
  const out: AffordableUnit[] = [];
  for (const c of complexes) {
    const best = complexAreas(c).filter((a) => a.count >= minCount && a.median <= maxPrice && ok(a.median, a.areaM2)).at(-1);
    if (best) out.push({ complex: c, areaM2: best.areaM2, count: best.count, median: best.median });
  }
  return out.sort((a, b) => b.median - a.median || b.count - a.count).slice(0, limit);
}

/**
 * 거래 가격이 같은 단지·같은 면적(소수점 버림) 중앙값보다 얼마나 높고 낮은지 (−0.1 = 10% 낮음).
 * 비교할 거래가 minCount건 미만이면 null
 */
export function vsComplexMedian(t: Trade, complexes: Complex[], minCount = 3): number | null {
  const c = complexes.find((x) => x.dong === t.dong && x.aptName === t.aptName && x.buildYear === t.buildYear);
  if (!c) return null;
  const same = c.trades.filter((x) => Math.floor(x[1]) === Math.floor(t.areaM2)).map((x) => x[3]);
  if (same.length < minCount) return null;
  const m = median(same);
  return m > 0 ? t.price / m - 1 : null;
}

/**
 * 같은 단지·면적에서 이보다 앞선 거래가 minPrior건 이상 있고 그 어느 것보다 비싸면 true (기간 안 최고가).
 * 같은 날 거래는 앞선 거래로 보지 않는다.
 */
export function isPeriodHigh(t: Trade, complexes: Complex[], minPrior = 3): boolean {
  const c = complexes.find((x) => x.dong === t.dong && x.aptName === t.aptName && x.buildYear === t.buildYear);
  if (!c) return false;
  const prior = c.trades.filter((x) => Math.floor(x[1]) === Math.floor(t.areaM2) && x[0] < t.date).map((x) => x[3]);
  return prior.length >= minPrior && t.price > Math.max(...prior);
}

export interface JeonseRiskUnit {
  complex: Complex;
  areaM2: number;
  /** 같은 면적 매매 중앙값 */
  sale: number;
  /** 같은 면적 전세 중앙값 */
  jeonse: number;
  ratio: number;
}

/**
 * 전세 중앙값이 매매 중앙값의 minRatio 이상인 단지·면적 (깡통전세 주의). 전세가율 높은 순.
 * 매매는 같은 면적 minSale건 이상일 때만 본다.
 */
export function highJeonseUnits(complexes: Complex[], byComplexArea: Record<string, number>, minRatio = 0.8, minSale = 2): JeonseRiskUnit[] {
  const out: JeonseRiskUnit[] = [];
  for (const c of complexes) {
    for (const a of complexAreas(c)) {
      if (a.count < minSale || a.median <= 0) continue;
      const jeonse = byComplexArea[complexKey({ dong: c.dong, aptName: c.aptName, areaM2: a.areaM2 })];
      if (!jeonse) continue;
      const ratio = jeonse / a.median;
      if (ratio >= minRatio) out.push({ complex: c, areaM2: a.areaM2, sale: a.median, jeonse, ratio });
    }
  }
  return out.sort((x, y) => y.ratio - x.ratio);
}

export interface ComplexHit {
  /** 시군구 코드 */
  code: string;
  aptName: string;
  dong: string;
  buildYear: number;
  count: number;
  /** 거래가 가장 많은 면적과 그 중앙값 */
  areaM2: number;
  median: number;
}

/** 여러 시군구의 거래에서 단지명(또는 동 이름)으로 찾는다. place: 구 이름 ('강남 래미안'처럼 섞어 찾을 때). 이름이 앞에서 맞는 것, 거래가 많은 것 먼저 */
export function searchComplexes(groups: Array<{ code: string; trades: Trade[]; place?: string }>, q: string, limit = 20): ComplexHit[] {
  const s = searchWords(q);
  if (!s.all) return [];
  const hits: Array<ComplexHit & { prefix: boolean }> = [];
  for (const g of groups) {
    for (const c of groupByComplex(g.trades)) {
      if (!matchesSearch(s, c.aptName, c.dong, g.place)) continue;
      const top = [...complexAreas(c)].sort((a, b) => b.count - a.count || a.areaM2 - b.areaM2)[0]!;
      hits.push({ code: g.code, aptName: c.aptName, dong: c.dong, buildYear: c.buildYear, count: c.count, areaM2: top.areaM2, median: top.median, prefix: squash(c.aptName).startsWith(s.all) });
    }
  }
  return hits
    .sort((a, b) => Number(b.prefix) - Number(a.prefix) || b.count - a.count)
    .slice(0, limit)
    .map(({ prefix: _p, ...h }) => h);
}

/** isPeriodHigh의 반대: 앞선 거래가 minPrior건 이상 있고 그 어느 것보다 싸면 true (기간 안 최저가) */
export function isPeriodLow(t: Trade, complexes: Complex[], minPrior = 3): boolean {
  const c = complexes.find((x) => x.dong === t.dong && x.aptName === t.aptName && x.buildYear === t.buildYear);
  if (!c) return false;
  const prior = c.trades.filter((x) => Math.floor(x[1]) === Math.floor(t.areaM2) && x[0] < t.date).map((x) => x[3]);
  return prior.length >= minPrior && t.price < Math.min(...prior);
}

/**
 * 시장 이상 신호 기준 (terrahoming 레이더와 같은 값).
 * 급변: 동 단위로 같은 단지·면적끼리 이번 달과 직전 3개월 중앙값을 짝지어 변화율의 중앙값을 낸다 (짝이 minSamples개 이상일 때만).
 * 동 전체 ㎡당 중앙값을 바로 비교하면 이번 달에 어떤 단지가 거래됐는지에 따라 크게 튄다.
 * 거래량: 직전 달(이번 달은 신고가 덜 들어와 항상 적다) 건수의 z점수. 기준 달이 minBaselineMonths 미만이면 보지 않는다.
 */
export const SIGNAL_RULES = { minSamples: 5, jumpPct: 5, priorMonths: 3, volumeZ: 2, minBaselineMonths: 6 };

export interface MarketSignals {
  /** 동별 이번 달 가격 변화 (같은 단지·면적 짝 기준, ±jumpPct% 이상만) */
  jumps: Array<{ dong: string; pct: number; pairs: number }>;
  /** 직전 달 거래량이 평소보다 크게 많을 때 */
  volume?: { month: string; count: number; mean: number; z: number };
}

export function marketSignals(trades: Trade[], today = new Date(), r = SIGNAL_RULES): MarketSignals {
  // 달은 한국 시간으로 센다 (서버는 보통 UTC라 매달 1일 0~9시에 지난달을 '이번 달'로 봤다)
  const kst = new Date(today.getTime() + 9 * 3600_000);
  const monthAgo = (n: number) => {
    const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const cur = monthAgo(0);
  const prevFrom = monthAgo(r.priorMonths);
  // 동 → 단지·면적 → 이번 달 / 직전 가격들
  const byDong = new Map<string, Map<string, { cur: number[]; prev: number[] }>>();
  for (const t of trades) {
    const m = t.date.slice(0, 7);
    const side = m === cur ? 'cur' : m >= prevFrom && m < cur ? 'prev' : null;
    if (!side) continue;
    const k = `${t.aptName}|${t.buildYear}|${Math.floor(t.areaM2)}`;
    if (!byDong.has(t.dong)) byDong.set(t.dong, new Map());
    const units = byDong.get(t.dong)!;
    if (!units.has(k)) units.set(k, { cur: [], prev: [] });
    units.get(k)![side].push(t.price);
  }
  const jumps: MarketSignals['jumps'] = [];
  for (const [dong, units] of byDong) {
    const ratios = [...units.values()].filter((v) => v.cur.length && v.prev.length).map((v) => median(v.cur) / median(v.prev) - 1);
    if (ratios.length < r.minSamples) continue;
    const pct = median(ratios) * 100;
    if (Math.abs(pct) >= r.jumpPct) jumps.push({ dong, pct: Math.round(pct * 10) / 10, pairs: ratios.length });
  }
  jumps.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));

  const ref = monthAgo(1);
  const counts = new Map<string, number>();
  for (const t of trades) counts.set(t.date.slice(0, 7), (counts.get(t.date.slice(0, 7)) ?? 0) + 1);
  // 기준선: 받은 자료의 첫 달부터 직전 달 전까지 (거래 0건인 달도 센다)
  const first = [...counts.keys()].sort()[0];
  const base: number[] = [];
  // 달 문자열이 이상하면(예: '2025-1x') 끝없이 돌지 않게 건너뛴다
  if (first && /^\d{4}-\d{2}$/.test(first))
    for (let [y, m] = first.split('-').map(Number) as [number, number]; ; m++) {
      if (m > 12) [y, m] = [y + 1, 1];
      const key = `${y}-${String(m).padStart(2, '0')}`;
      if (key >= ref) break;
      base.push(counts.get(key) ?? 0);
    }
  let volume: MarketSignals['volume'];
  if (base.length >= r.minBaselineMonths) {
    const mean = base.reduce((a, b) => a + b, 0) / base.length;
    const sd = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length);
    const count = counts.get(ref) ?? 0;
    const z = sd > 0 ? (count - mean) / sd : 0;
    if (z >= r.volumeZ) volume = { month: ref, count, mean: Math.round(mean), z: Math.round(z * 10) / 10 };
  }
  return { jumps, ...(volume ? { volume } : {}) };
}

/**
 * 지금 사는 집 근처 신규 전세 기준가 (역전세 점검용).
 * 갱신·월세는 빼고, 같은 단지·면적(±3㎡) → 같은 동·면적대 → 구 전체 면적대 순으로 표본이 minSamples건 되는 첫 범위를 쓴다.
 * 범위마다 기간은 3개월부터 12개월까지 넓힌다. 아무 범위도 표본이 없으면 null.
 * 이름이 여러 단지에 걸리면('현대') 섞은 값을 단지 시세로 보지 않고 넓은 범위를 쓰며, 걸린 단지를 ambiguous로 알려 준다
 */
export function jeonseBenchmark(
  rents: Rent[],
  target: { areaM2: number; aptName?: string; dong?: string },
  today = new Date(),
  w = BASE_PRICE_WINDOW,
): { median: number; samples: number; windowMonths: number; scope: 'complex' | 'dong' | 'district'; ambiguous?: string[] } | null {
  const jeonse = rents.filter((r) => r.monthlyRent === 0 && !r.renewal);
  const band = bandOf(target.areaM2);
  const q = target.aptName ? searchWords(target.aptName).all : undefined;
  const scopes: Array<['complex' | 'dong' | 'district', (r: Rent) => boolean]> = [];
  const nameOf = (r: Rent) => squash(r.aptName);
  // 이름에 걸리는 단지 (동·이름별). 이름이 똑같은 단지가 있으면 그것만
  const hits = new Map<string, Rent>();
  if (q) for (const r of rents) if (nameOf(r).includes(q) && (!target.dong || r.dong === target.dong)) hits.set(`${r.dong}|${nameOf(r)}`, r);
  const exact = [...hits.values()].filter((r) => nameOf(r) === q);
  const found = exact.length ? exact : [...hits.values()];
  const one = found.length === 1 ? found[0]! : undefined;
  const ambiguous = found.length > 1 ? found.map((r) => `${r.dong} ${r.aptName}`).sort((a, b) => a.localeCompare(b, 'ko')) : undefined;
  // 걸린 단지가 모두 한 동에 있으면 동까지는 좁힐 수 있다
  const dong = target.dong ?? (found.length && found.every((r) => r.dong === found[0]!.dong) ? found[0]!.dong : undefined);
  if (one) scopes.push(['complex', (r) => r.dong === one.dong && nameOf(r) === nameOf(one) && Math.abs(r.areaM2 - target.areaM2) <= 3]);
  if (dong) scopes.push(['dong', (r) => r.dong === dong && bandOf(r.areaM2) === band]);
  scopes.push(['district', (r) => bandOf(r.areaM2) === band]);
  for (const [scope, keep] of scopes) {
    const xs: ComplexTrade[] = jeonse.filter(keep).map((r) => [r.date, r.areaM2, r.floor, r.deposit]);
    if (!xs.length) continue;
    const b = basePrice(xs, today, w);
    if (!b.thin) return { median: Math.round(b.median), samples: b.samples, windowMonths: b.windowMonths, scope, ...(ambiguous && { ambiguous }) };
  }
  // 어느 범위도 표본을 못 채우면 가장 좁은 범위의 얇은 값이라도 (표본 수를 같이 보여 준다)
  for (const [scope, keep] of scopes) {
    const xs: ComplexTrade[] = jeonse.filter(keep).map((r) => [r.date, r.areaM2, r.floor, r.deposit]);
    if (xs.length) {
      const b = basePrice(xs, today, w);
      return { median: Math.round(b.median), samples: b.samples, windowMonths: b.windowMonths, scope, ...(ambiguous && { ambiguous }) };
    }
  }
  return null;
}

/** '그때 샀다면' 비교에 쓰는 예금 연 수익률 % (terrahoming 페이퍼 포지션 기본값과 같다) */
export const DEPOSIT_BENCHMARK_PCT = 3.5;

/**
 * '그때 샀다면': 담은 날 기준가에서 지금 기준가까지 변화와, 같은 기간 예금에 넣었을 때 늘었을 비율 (둘 다 %).
 * 예측 없이 실제 거래 기준가만 쓴다
 */
export function holdingVsDeposit(basePriceThen: number, basePriceNow: number, fromIso: string, todayIso: string, depositAnnualPct: number): { pricePct: number; depositPct: number; days: number } {
  const days = Math.max(0, Math.round((new Date(`${todayIso}T00:00:00`).getTime() - new Date(`${fromIso}T00:00:00`).getTime()) / 86_400_000));
  return {
    pricePct: basePriceThen > 0 ? (basePriceNow / basePriceThen - 1) * 100 : 0,
    depositPct: ((1 + depositAnnualPct / 100) ** (days / 365) - 1) * 100,
    days,
  };
}
