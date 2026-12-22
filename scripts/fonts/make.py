#!/usr/bin/env python3
"""화면 글에 쓰는 글자만 모은 글꼴 한 파일을 만든다 (Noto Sans KR 가변, 굵기 400~800, OFL).

왜: Google Fonts 조각을 그대로 쓰면 한 화면에 조각을 17개(325KB) 받았다. 앱 글자와 자주 쓰는 글자를 한 파일(약 100KB)로 모아
먼저 받고, 나머지 글자(단지 이름의 드문 글자 등)는 예전 조각을 그 글자가 나올 때만 받는다.

쓰기: pip install fonttools brotli
      curl -Lo /tmp/NotoSansKR.ttf 'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf'
      python3 scripts/fonts/make.py /tmp/NotoSansKR.ttf
화면 글을 많이 고쳐 e2e/font-subset.spec.ts 가 실패하면 다시 돌리고 바뀐 파일을 함께 커밋한다.
만드는 것: public/fonts/app-<해시>.woff2, public/fonts/rest-<해시>.css, app/fonts.css, lib/fontFiles.ts
"""
import glob, hashlib, os, re, subprocess, sys, tempfile

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web')
ENGINE = os.path.join(WEB, '../../packages/engine/src')
FONTS = os.path.join(WEB, 'public/fonts')
SLICES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'slices.txt')  # 조각 번호와 글자 범위 (Google Fonts)
TARGET = 1100  # 앱 글자에 자주 쓰는 글자를 더해 이만큼


def source_chars():
    files = [f for pat in ('components/*.tsx', 'lib/*.ts', 'app/**/*.tsx') for f in glob.glob(os.path.join(WEB, pat), recursive=True)]
    files += glob.glob(os.path.join(ENGINE, '**/*.ts'), recursive=True)
    text = ''
    for f in files:
        s = re.sub(r'/\*.*?\*/', '', open(f, encoding='utf-8').read(), flags=re.S)
        text += re.sub(r'(^|\s)//[^\n]*', '', s)
    return {ord(c) for c in text if ord(c) > 126} | set(range(32, 127)) | {0xA0}


def parse(r):
    out = set()
    for part in r.split(','):
        a = part.strip()[2:].split('-')
        out |= set(range(int(a[0], 16), int(a[-1], 16) + 1))
    return out


def fmt(chars):
    out, run = [], []
    for c in sorted(chars) + [None]:
        if run and c != run[-1] + 1 if c is not None else run:
            out.append(f'U+{run[0]:x}' if len(run) == 1 else f'U+{run[0]:x}-{run[-1]:x}')
            run = []
        if c is not None:
            run.append(c)
    return ','.join(out)


def main(src):
    from fontTools.ttLib import TTFont
    slices = [(n, parse(r)) for n, r in (line.rstrip('\n').split(' ', 1) for line in open(SLICES))]
    app = source_chars()
    have = set(TTFont(src).getBestCmap())
    want = set(app)
    # 앱 글자가 많이 든 조각일수록 자주 쓰는 글자다: 그 조각부터 통째로 더한다
    for _, c in sorted(slices, key=lambda x: -len(x[1] & app) / len(x[1])):
        if len(want) >= TARGET:
            break
        want |= c
    want &= have
    with tempfile.TemporaryDirectory() as d:
        run = lambda *a: subprocess.run(a, check=True)
        open(f'{d}/u', 'w').write(','.join(f'U+{c:04X}' for c in sorted(want)))
        run('pyftsubset', src, f'--unicodes-file={d}/u', '--layout-features=kern,tnum,ccmp,locl,mark,mkmk', '--no-hinting', f'--output-file={d}/s.ttf')
        run('fonttools', 'varLib.instancer', f'{d}/s.ttf', 'wght=400:800', '-o', f'{d}/i.ttf', '-q')
        run('fonttools', 'ttLib.woff2', 'compress', '-o', f'{d}/o.woff2', f'{d}/i.ttf')
        font = open(f'{d}/o.woff2', 'rb').read()
    for f in glob.glob(f'{FONTS}/app-*.woff2') + glob.glob(f'{FONTS}/rest-*.css'):
        os.remove(f)
    face = "@font-face{font-family:'Noto Sans KR';font-style:normal;font-weight:400 800;font-display:swap;src:url(%s) format('woff2');unicode-range:%s}\n"
    fname = f'app-{hashlib.sha256(font).hexdigest()[:8]}.woff2'
    open(f'{FONTS}/{fname}', 'wb').write(font)
    # 겹치는 글자가 있으면 뒤에 온 쪽을 받으므로, 조각에서는 앱 글꼴에 든 글자를 뺀다
    rest = ''.join(face % (f'/fonts/noto-sans-kr/{n}.woff2', fmt(c - want)) for n, c in slices if c - want)
    rname = f'rest-{hashlib.sha256(rest.encode()).hexdigest()[:8]}.css'
    open(f'{FONTS}/{rname}', 'w').write(rest)
    note = '/* Noto Sans KR (SIL Open Font License 1.1). 화면 글에 쓰는 글자만 모은 한 파일. scripts/fonts/make.py 가 만든다 (손으로 고치지 않는다) */\n'
    open(f'{WEB}/app/fonts.css', 'w').write(note + face % (f'/fonts/{fname}', fmt(want)))
    open(f'{WEB}/lib/fontFiles.ts', 'w').write(f"/** scripts/fonts/make.py 가 만든다 (손으로 고치지 않는다) */\nexport const APP_FONT = '/fonts/{fname}';\nexport const REST_FONT_CSS = '/fonts/{rname}';\n")
    print(f'{fname} {len(font) // 1024}KB, 글자 {len(want)}개 (앱 {len(app)}), {rname} {len(rest) // 1024}KB')


main(sys.argv[1])
