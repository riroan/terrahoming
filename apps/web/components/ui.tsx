'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { comma2, GYEONGGI_OTHER, districtsOf, formatManwon, parseManwon, type Province } from '@terrahoming/engine';

export const field =
  'w-full min-h-11 rounded-lg border border-line bg-stone px-3 py-2 text-ink outline-none focus:ring-2 focus:ring-brick';
export const labelCls = 'mb-1 flex min-h-6 items-center gap-1 text-sm text-mute';
export const panel = 'rounded-2xl border border-line bg-panel p-5';

/** 용어 옆의 ⓘ 아이콘. 마우스를 올리거나 누르면(키보드는 포커스) 말풍선이 뜬다. */
export function Help({ term, children }: { term: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  // 화면 밖으로 나가는 만큼 말풍선을 옮긴다 (px)
  const [shift, setShift] = useState(0);
  // 아래에 자리가 없고 위에는 있으면 위로 띄운다
  const [up, setUp] = useState(false);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) {
      setUp(false);
      return setShift(0);
    }
    const t = tipRef.current?.getBoundingClientRect();
    const btn = ref.current?.getBoundingClientRect();
    if (!t || !btn) return;
    setUp(btn.bottom + t.height + 14 > window.innerHeight && btn.top > t.height + 14);
    const pad = 8;
    const vw = document.documentElement.clientWidth;
    // 이미 옮긴 만큼을 빼고 원래 자리 기준으로 다시 잰다
    const left = t.left - shift;
    const right = t.right - shift;
    setShift(right > vw - pad ? vw - pad - right : left < pad ? pad - left : 0);
    // shift는 결과값이라 의존성에 넣지 않는다
  }, [open, alignRight]);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    setAlignRight(!!r && r.left > window.innerWidth / 2);
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex shrink-0 align-middle" onPointerEnter={(e) => e.pointerType === 'mouse' && show()} onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}>
      <button
        type="button"
        aria-label={`${term} 설명`}
        aria-describedby={open ? id : undefined}
        onClick={show}
        onFocus={show}
        onBlur={() => setOpen(false)}
        className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-mute/70 print:hidden after:absolute after:-inset-y-2.5 after:-left-5 after:right-0 after:content-[''] hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-brick"
      >
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4">
          <circle cx="8" cy="8" r="6.6" />
          <path d="M8 7.2v4" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="0.5" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {open && (
        <span
          ref={tipRef}
          id={id}
          // transform으로 옮기면 원래 자리만큼 페이지 폭이 늘어난 것으로 계산된다
          style={shift ? (alignRight ? { marginRight: -shift } : { marginLeft: shift }) : undefined}
          role="tooltip"
          className={`absolute z-40 block w-max max-w-[min(18rem,calc(100vw-2.5rem))] whitespace-normal ${up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} rounded-lg bg-ink px-3 py-2 text-left text-[13px] font-normal leading-relaxed text-stone shadow-lg ${alignRight ? 'right-0' : 'left-0'}`}
        >
          {children}
        </span>
      )}
    </span>
  );
}

/**
 * 숫자 입력 칸의 글자 상태. 입력하는 동안은 친 글자를 그대로 보여 주고(부모가 값을 고쳐도 덮어쓰지 않는다),
 * 칸을 비우면 onClear(있으면)를 부르고 빈칸으로 둔다. 포커스가 없을 때 값이 바뀌면 그 값을 보여 준다.
 */
function useNumberField(value: number | null, onChange: (v: number) => void, onClear: (() => void) | undefined, required: boolean | undefined, showMissing: boolean | undefined, min = 0, parse: (t: string) => number | null = (t) => parseFloat(t), display: (v: number) => string = String) {
  const [text, setText] = useState<string | null>(value === null ? '' : null);
  // 한 번 들렀다 나간 칸만 '필수' 안내를 띄운다 (처음 열자마자 빨갛게 하지 않게)
  const [touched, setTouched] = useState(false);
  const focused = useRef(false);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    // 바깥(버튼·예시값 되돌리기 등)에서 바뀐 값은 바로 보여 준다
    if (!focused.current) setText(value === null ? '' : null);
  }
  // 보기 좋게(예: 쉼표) 보여 준다. 칸을 누를 때 바꾸면 Tab으로 들어와 전체 선택한 채 치는 입력이 덮어쓰지 못하고 뒤에 붙으므로,
  // 입력하는 동안은 친 그대로 두고 칸을 벗어나면 다시 맞춘다 (쉼표가 섞여도 읽을 때 뺀다)
  const shown = text ?? (value === null ? '' : display(value));
  const empty = shown.trim() === '';
  return {
    shown,
    missing: Boolean(required) && empty && (touched || Boolean(showMissing)),
    onChange: (raw: string) => {
      // 0이 들어 있던 칸에 이어 치면 '03000'처럼 보이므로 앞의 0을 뗀다 ('0.5'는 그대로)
      const t = raw.replace(/^0+(?=\d)/, '');
      setText(t);
      if (t.trim() === '') {
        if (onClear) onClear();
        else if (!required) onChange(Math.max(min, 0));
        return;
      }
      const n = parse(t);
      if (n !== null && Number.isFinite(n)) onChange(Math.max(min, n));
    },
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      setTouched(true);
      // 필수 칸·비울 수 있는 칸은 빈칸 그대로, 그 밖에는 부모가 정한 값(0이나 최솟값으로 고친 값)을 보여 준다
      setText((t) => (t !== null && t.trim() === '' && (required || onClear) ? '' : null));
    },
    /** 버튼으로 바꿀 때 */
    reset: () => setText(null),
  };
}

const MissingNote = ({ id }: { id: string }) => (
  <p id={id} className="mt-1 text-[13px] font-bold text-brick">
    필수 항목이에요. 값을 넣어 주세요.
  </p>
);

/** 만원 단위 금액 입력. 아래에 억 단위로 읽어 주고 빠른 증감 버튼을 둔다. value가 null이면 빈칸 */
/** 만원 칸에 이 값 이상이면 원 단위로 넣은 게 아닌지 묻는다 (100억) */
const WON_SUSPECT = 1_000_000;

export function MoneyInput(props: {
  id: string;
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  /** 칸을 비웠을 때 (없고 required가 아니면 0으로 본다) */
  onClear?: () => void;
  required?: boolean;
  /** 제출을 시도했으면 true: 들르지 않은 빈 칸에도 '필수' 안내 */
  showMissing?: boolean;
  placeholder?: string;
  steps?: number[];
  /** 증감 버튼을 숨긴다 (칸이 여러 개 이어질 때) */
  noSteps?: boolean;
  help?: React.ReactNode;
}) {
  const steps = props.steps ?? [1_000, 10_000];
  // '2억 5천'처럼 한글 단위도 받는다
  const f = useNumberField(props.value, props.onChange, props.onClear, props.required, props.showMissing, 0, parseManwon, comma2);
  const errId = `${props.id}-missing`;
  // 100억(만원) 이상이면 원 단위로 넣었을 가능성이 크다 (예: 2억을 200000000으로)
  const asWon = props.value !== null && props.value >= WON_SUSPECT ? Math.round(props.value / 10_000) : null;
  // 1억이 안 되면 칸의 '9,000 만원'과 똑같은 말이라 읽어 주지 않는다 (한글 단위로 친 동안에는 어떻게 알아들었는지 보여 준다)
  const readout = props.value !== null && f.shown.trim() !== '' && (props.value >= 10_000 || /[가-힣]/.test(f.shown)) ? `${formatManwon(props.value)}원` : '';
  return (
    <div>
      <div className={labelCls}>
        <label htmlFor={props.id} className="min-w-0">
          {props.label}
          {props.required && <span className="ml-0.5 text-brick" aria-hidden>*</span>}
        </label>
        {props.help}
        {/* 읽어 주는 영역은 늘 두고 글자만 바꾼다 (빈칸이면 비움) */}
        <span className="num ml-auto text-[13px] font-bold text-ink" aria-live="polite">
          {readout}
        </span>
      </div>
      <div className="relative">
        <input
          id={props.id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={f.shown}
          required={props.required}
          aria-invalid={f.missing || undefined}
          aria-describedby={f.missing ? errId : undefined}
          placeholder={props.placeholder}
          onChange={(e) => f.onChange(e.target.value)}
          onFocus={f.onFocus}
          onBlur={f.onBlur}
          className={`${field} pr-12 ${f.missing ? 'ring-2 ring-brick' : ''}`}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-mute">만원</span>
      </div>
      {f.missing && <MissingNote id={errId} />}
      {asWon !== null && (
        <p className="mt-1 text-[13px] font-bold text-brick" role="alert">
          만원 단위예요. 원으로 넣으셨나요?{' '}
          <button type="button" onClick={() => { f.reset(); props.onChange(asWon); }} className="min-h-9 underline">
            {formatManwon(asWon)}원으로 고치기
          </button>
        </p>
      )}
      {!props.noSteps && <div className="mt-1 flex flex-wrap justify-end gap-1 print:hidden">
        {[
          { d: -steps[0]!, t: `−${formatManwon(steps[0]!)}` },
          { d: steps[0]!, t: `+${formatManwon(steps[0]!)}` },
          ...(steps[1] ? [{ d: steps[1], t: `+${formatManwon(steps[1])}` }] : []),
        ].map((b) => (
          <button
            key={b.t}
            type="button"
            onClick={() => {
              // 빈칸·0에서 빼기는 아무것도 안 한다 (0이 들어가 필수 칸이 채워진 것처럼 되지 않게)
              if (!props.value && b.d < 0) return;
              f.reset();
              props.onChange(Math.max(0, (props.value ?? 0) + b.d));
            }}
            // 뺄 것이 없으면 흐리게. disabled로 두면 0까지 줄인 순간 포커스를 잃어 aria로만 알린다
            aria-disabled={!props.value && b.d < 0 ? true : undefined}
            className="num min-h-9 min-w-10 rounded-full border border-line px-2.5 text-[12px] text-mute hover:border-mute hover:text-ink active:bg-stone aria-disabled:pointer-events-none aria-disabled:opacity-40"
            aria-label={`${props.label} ${b.t}`}
          >
            {b.t}
          </button>
        ))}
      </div>}
    </div>
  );
}

/** 숫자 입력. value가 null이면 빈칸 */
/** 개월 수를 '14년', '1년 3개월', '5개월'로 */
export const span = (m: number) => [Math.floor(m / 12) > 0 ? `${Math.floor(m / 12)}년` : '', m % 12 > 0 ? `${m % 12}개월` : ''].filter(Boolean).join(' ') || '0개월';

/** 연 금리·상승률·수익률의 한도(%). 4.5를 45로 잘못 넣고 30년을 복리로 굴리면 말이 안 되는 금액이 된다 */
export const YEARLY_MAX = 30;
const UNIT_MAX: Record<string, number> = { '%': 100, 년: 100, 년째: 100, 세: 150, 일: 3_650, '㎡': 1_000 };
export function NumberInput(props: {
  id: string;
  label: string;
  unit: string;
  value: number | null;
  step: number;
  onChange: (v: number) => void;
  onClear?: () => void;
  required?: boolean;
  /** 제출을 시도했으면 true: 들르지 않은 빈 칸에도 '필수' 안내 */
  showMissing?: boolean;
  placeholder?: string;
  help?: React.ReactNode;
  /** 가장 작은 값 (기본 0). 음수를 받으면 빼기 기호가 있는 키보드를 띄운다 */
  min?: number;
  /** 단위의 기본 한도(UNIT_MAX)보다 낮은 한도. 해마다 쌓이는 비율은 YEARLY_MAX */
  max?: number;
}) {
  const min = props.min ?? 0;
  // 비율·기간 칸에 금액을 잘못 넣으면(예: 45000%) 복리 계산이 무한대가 된다: 단위마다 말이 되는 가장 큰 값까지만
  const max = props.max ?? UNIT_MAX[props.unit] ?? Infinity;
  const f = useNumberField(props.value, (v) => props.onChange(Math.min(max, v)), props.onClear, props.required, props.showMissing, min);
  const errId = `${props.id}-missing`;
  return (
    <div>
      <div className={labelCls}>
        <label htmlFor={props.id} className="min-w-0">
          {props.label}
          {props.required && <span className="ml-0.5 text-brick" aria-hidden>*</span>}
        </label>
        {props.help}
      </div>
      <div className="relative">
        <input
          id={props.id}
          type="number"
          inputMode={min < 0 ? 'text' : 'decimal'}
          min={min}
          max={Number.isFinite(max) ? max : undefined}
          step={props.step}
          value={f.shown}
          required={props.required}
          aria-invalid={f.missing || undefined}
          aria-describedby={f.missing ? errId : undefined}
          placeholder={props.placeholder}
          onChange={(e) => f.onChange(e.target.value)}
          onFocus={f.onFocus}
          onBlur={f.onBlur}
          className={`${field} ${props.unit.length <= 1 ? 'pr-8' : 'pr-12'} ${f.missing ? 'ring-2 ring-brick' : ''}`}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-mute">{props.unit}</span>
      </div>
      {f.missing && <MissingNote id={errId} />}
    </div>
  );
}

/** 앱 스타일의 드롭다운 (WAI-ARIA select-only combobox). 키보드: ↑↓ Home End Enter Esc, 글자 입력으로 찾기 */
export function Select<T extends string>(props: {
  id: string;
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
  className?: string;
  help?: React.ReactNode;
  /** 라벨을 화면에는 숨기고 읽어 주기만 한다 (고른 값만 봐도 뜻이 통할 때) */
  hideLabel?: boolean;
}) {
  const { id, options, value } = props;
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const selected = Math.max(0, options.findIndex(([v]) => v === value));
  const [active, setActive] = useState(selected);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });

  const openList = () => {
    const r = boxRef.current?.getBoundingClientRect();
    setUp(!!r && window.innerHeight - r.bottom < 260 && r.top > window.innerHeight - r.bottom);
    setActive(selected);
    setOpen(true);
  };
  const choose = (i: number) => {
    const o = options[i];
    if (o) props.onChange(o[0]);
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-o${active}`)}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  const onKey = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    const move = (i: number) => {
      e.preventDefault();
      if (!open) openList();
      setActive(Math.min(last, Math.max(0, i)));
    };
    switch (e.key) {
      case 'ArrowDown':
        return open ? move(active + 1) : move(selected);
      case 'ArrowUp':
        return open ? move(active - 1) : move(selected);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        e.preventDefault();
        return open ? choose(active) : openList();
      case 'Escape':
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        return;
      case 'Tab':
        return setOpen(false);
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          const now = Date.now();
          const t = (now - typed.current.at < 700 ? typed.current.text : '') + e.key;
          typed.current = { text: t, at: now };
          const i = options.findIndex(([, label]) => label.startsWith(t));
          if (i >= 0) move(i);
        }
    }
  };

  return (
    <div className={props.className}>
      <div className={props.hideLabel ? 'sr-only' : labelCls}>
        <span id={`${id}-label`} onClick={() => document.getElementById(id)?.focus()}>
          {props.label}
        </span>
        {props.help}
      </div>
      <div ref={boxRef} className="relative">
        <div
          id={id}
          role="combobox"
          tabIndex={0}
          aria-labelledby={`${id}-label`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open ? `${id}-o${active}` : undefined}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onKey}
          className={`${field} flex cursor-pointer select-none items-center justify-between gap-2 pr-2.5 hover:border-mute/60 ${open ? 'ring-2 ring-brick' : ''}`}
        >
          <span className="truncate">{options[selected]?.[1]}</span>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden className={`flex-none text-mute transition-transform ${open ? 'rotate-180' : ''}`}>
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          tabIndex={-1}
          hidden={!open}
          className={`absolute inset-x-0 z-40 max-h-72 overflow-auto rounded-xl border border-line bg-panel p-1 shadow-lg ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}
        >
          {options.map(([v, label], i) => (
            <li
              key={v}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === selected}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(i)}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 text-[15px] ${i === active ? 'bg-stone' : ''} ${i === selected ? 'font-bold' : ''}`}
            >
              <span>{label}</span>
              {i === selected && (
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden className="flex-none text-brick">
                  <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface Series {
  label: string;
  values: number[];
  /** CSS 색 (var() 가능) */
  color: string;
  area?: boolean;
  dashed?: boolean;
}

/**
 * 가벼운 선 그래프. 실제 픽셀 크기로 그리고 크기가 바뀌면 다시 그린다.
 * x축은 xLabels 개수만큼 균등 간격.
 */
/** v 이상인 가장 작은 1·2·2.5·5 × 10ⁿ */
export function niceStep(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** 누른 버튼이 화면에서 사라지면 키보드·화면낭독기의 자리가 맨 위로 튄다: 그때만 이어서 쓸 곳으로 옮긴다 */
export function focusNext(selector: string) {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>(selector)?.focus();
  });
}

/**
 * 그래프가 놓인 자리의 폭. 요소가 붙는 순간마다 잰다: 자료가 모자라 안 그리다가 나중에 그려도 놓치지 않고, 첫 그림부터 맞는 폭이다
 */
export function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [w, setW] = useState(300);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect();
    if (!el) return;
    ro.current = new ResizeObserver(() => setW(el.clientWidth));
    ro.current.observe(el);
    setW(el.clientWidth);
  }, []);
  return [ref, w];
}

export function LineChart({ series, xLabels, format, height = 260, marker, fit = false, hideLegend = false, dots = false }: {
  series: Series[];
  xLabels: string[];
  format: (v: number) => string;
  height?: number;
  /** y축을 0이 아니라 값 범위에 맞춘다 (작은 변화를 볼 때) */
  fit?: boolean;
  hideLegend?: boolean;
  /** 점과 마지막 값 표시 */
  dots?: boolean;
  /** 세로 표시선 위치 (인덱스, 소수 가능)와 글자 */
  marker?: { at: number; label: string };
}) {
  const [ref, w] = useWidth();

  const H = height;
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  const hi = Math.max(1, ...all);
  const lo = fit ? Math.min(...all) : 0;
  const span = fit ? Math.max(hi - lo, hi * 0.04) : hi;
  const min = fit ? lo - span * 0.25 : 0;
  const max = fit ? hi + span * 0.25 : hi * 1.08;
  // 0부터 그릴 때는 1·2·2.5·5 × 10ⁿ 간격의 반듯한 눈금 (예: 1억 5,000만, 3억, 4억 5,000만)
  const step = niceStep(hi / 4);
  const gridVals = fit ? [lo, (lo + hi) / 2, hi] : Array.from({ length: Math.floor(max / step) }, (_, i) => step * (i + 1));
  // 눈금 글자는 그래프 오른쪽 바깥 자리에 둬 선·점과 겹치지 않게 한다 (12px: 한글 약 12px, 숫자·기호 약 7px)
  const labelW = Math.max(0, ...gridVals.map((g) => [...format(g)].reduce((a, c) => a + (/[가-힣]/.test(c) ? 12 : 7), 0)));
  const pad = { l: 8, r: labelW + 12, t: 16, b: 26 };
  const n = Math.max(2, xLabels.length);
  const x = (i: number) => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  // 글자 간격이 고르게: 칸 수가 나누어떨어지는 간격이 있으면 처음부터 끝까지, 없으면 끝에서부터 센다 (7·9·11·12월 대신 8·10·12월)
  const minEvery = Math.ceil(xLabels.length / (w < 520 ? 4 : 8));
  const every = [minEvery, minEvery + 1, minEvery + 2].find((e) => (xLabels.length - 1) % e === 0) ?? minEvery;
  const [hover, setHover] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - pad.l) / (w - pad.l - pad.r)) * (n - 1));
    setHover(Math.max(0, Math.min(xLabels.length - 1, i)));
  };
  // 툴팁은 글 길이만큼 넓어진다: 잰 폭으로 커서 오른쪽에 두고, 넘치면 왼쪽에, 그래도 안 되면 왼쪽 끝에
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipW, setTipW] = useState(170);
  useLayoutEffect(() => {
    if (hover !== null && tipRef.current) setTipW(tipRef.current.offsetWidth);
  }, [hover]);
  const tipLeft = hover === null ? 0 : x(hover) + 10 + tipW <= w ? x(hover) + 10 : Math.max(0, x(hover) - 10 - tipW);

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      <svg
        width={w}
        height={H}
        role="img"
        aria-label={series
          .map((s) => {
            const i0 = s.values.findIndex((v) => Number.isFinite(v));
            let i1 = s.values.length - 1;
            while (i1 > i0 && !Number.isFinite(s.values[i1])) i1--;
            return i0 < 0 ? s.label : `${s.label}: ${xLabels[i0] ?? ''} ${format(s.values[i0]!)}에서 ${xLabels[i1] ?? ''} ${format(s.values[i1]!)}`;
          })
          .join(', ')}
        className="block touch-pan-y"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {gridVals.map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={w - pad.r} y1={y(g)} y2={y(g)} stroke="var(--color-line)" strokeWidth={1} />
          </g>
        ))}
        {/* 0부터 그리는 그래프의 바닥선 */}
        {!fit && <line x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-mute)" strokeWidth={1} />}
        {series.map((s) => {
          // 값이 없는 자리(거래가 없던 달)는 건너뛰고 앞뒤를 잇는다. 자리는 비워 둬 시간 간격이 맞는다
          const at = s.values.flatMap((v, i) => (Number.isFinite(v) ? [i] : []));
          const pts = at.map((i) => `${x(i)},${y(s.values[i]!)}`).join(' ');
          return (
            <g key={s.label}>
              {s.area && at.length > 1 && (
                <polygon points={`${x(at[0]!)},${y(min)} ${pts} ${x(at.at(-1)!)},${y(min)}`} fill={s.color} opacity={0.14} />
              )}
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth={2.5} strokeDasharray={s.dashed ? '6 5' : undefined} strokeLinejoin="round" />
              {dots && at.map((i) => <circle key={i} cx={x(i)} cy={y(s.values[i]!)} r={3.5} fill="var(--color-panel)" stroke={s.color} strokeWidth={2} />)}
            </g>
          );
        })}
        {marker && (
          <g>
            <line x1={x(marker.at)} x2={x(marker.at)} y1={pad.t} y2={H - pad.b} stroke="var(--color-brick)" strokeWidth={1.5} />
            <text
              x={x(marker.at) > w / 2 ? x(marker.at) - 6 : x(marker.at) + 6}
              y={H - pad.b - 10}
              textAnchor={x(marker.at) > w / 2 ? 'end' : 'start'}
              fontSize={13}
              fontWeight={700}
              fill="var(--color-brick)"
              style={{ paintOrder: 'stroke', stroke: 'var(--color-panel)', strokeWidth: 4 }}
            >
              {marker.label}
            </text>
          </g>
        )}
        {/* 눈금 글자는 그래프 오른쪽 바깥 자리에 (선·점·목표 표시와 겹치지 않게) */}
        {gridVals.map((g) => (
          <text key={g} x={w - 2} y={y(g) + 4} textAnchor="end" fontSize={12} fill="var(--color-mute)">
            {format(g)}
          </text>
        ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--color-mute)" strokeWidth={1} strokeDasharray="3 3" />
            {series.map((s) =>
              Number.isFinite(s.values[hover]) ? (
                <circle key={s.label} cx={x(hover)} cy={y(s.values[hover]!)} r={4.5} fill={s.color} stroke="var(--color-panel)" strokeWidth={2} />
              ) : null,
            )}
          </g>
        )}
        {xLabels.map((l, i) =>
          (xLabels.length - 1 - i) % every === 0 ? (
            <text key={i} x={x(i)} y={H - 6} fontSize={12} fill="var(--color-mute)" textAnchor={i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}>
              {l}
            </text>
          ) : null,
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 w-max max-w-[calc(100%-1rem)] rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] shadow-md"
          ref={tipRef}
          style={{ left: tipLeft }}
          aria-hidden
        >
          <p className="font-bold">{xLabels[hover]}</p>
          {series.map((s) => (
            <p key={s.label} className="flex items-center gap-1.5">
              <i className={`inline-block w-3 flex-none border-t-2 ${s.dashed ? 'border-dashed' : ''}`} style={{ borderColor: s.color }} />
              <span className="min-w-0 flex-1 text-mute">{s.label}</span>
              <span className="num ml-2">{Number.isFinite(s.values[hover]) ? format(s.values[hover]!) : '–'}</span>
            </p>
          ))}
        </div>
      )}
      <div className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute ${hideLegend ? 'sr-only' : ''}`}>
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <i className={`inline-block w-4 border-t-2 ${s.dashed ? 'border-dashed' : ''}`} style={{ borderColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 시·군·구 고르기 항목. 서울은 구를 몰라도 규제가 같으니 "아직 몰라요"를 맨 앞에 둔다 */
export function districtOptions(p: Province): ReadonlyArray<readonly [string, string]> {
  const list = districtsOf(p).map((d) => [d, d === GYEONGGI_OTHER ? `${d} (용인 처인구 등, 비규제)` : d] as const);
  if (p === 'seoul') return [['', '아직 몰라요 (서울 어디든)'] as const, ...list];
  if (p === 'gyeonggi') return [['', '아직 몰라요 (규제지역 기준)'] as const, ...list];
  if (p === 'other') return [['', '아직 몰라요'] as const, ...list];
  return list;
}

/** 불러오는 동안 자리를 잡아 두는 회색 틀. 화면 낭독기에는 label을 읽어 준다 */
export function Skeleton({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="status" className="animate-pulse motion-reduce:animate-none">
      <span className="sr-only">{label}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}
