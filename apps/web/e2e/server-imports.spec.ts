import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 서버 화면이 'use client' 파일에서 컴포넌트가 아닌 함수를 가져오면 그 화면은 운영에서 500이 난다
// (/complex가 kaptLine으로 깨졌던 일). e2e 서버에는 DB가 없어 그런 화면을 띄워 볼 수 없으니 소스를 직접 본다
const ROOT = join(__dirname, '..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
const isClient = (src: string) => /^\s*['"]use client['"]/.test(src);
const resolve = (spec: string, from: string) => {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? join(from, '..', spec) : null;
  if (!base) return null;
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
    try {
      return readFileSync(base + ext, 'utf8');
    } catch {}
  }
  return null;
};

test('서버 화면은 클라이언트 파일에서 컴포넌트(대문자 이름)만 가져온다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const bad: string[] = [];
  for (const file of walk(join(ROOT, 'app'))) {
    const src = readFileSync(file, 'utf8');
    if (isClient(src) || !/(page|layout)\.tsx$/.test(file)) continue;
    for (const m of src.matchAll(/import\s+(?!type\b)\{([^}]+)\}\s+from\s+'([^']+)'/g)) {
      const target = resolve(m[2]!, file);
      if (!target || !isClient(target)) continue;
      for (const name of m[1]!.split(',').map((s) => s.trim().replace(/^type\s+.*/, '').split(/\s+as\s+/)[0]!.trim()).filter(Boolean))
        if (!/^[A-Z]/.test(name)) bad.push(`${file.replace(ROOT + '/', '')}: ${name} ← ${m[2]}`);
    }
  }
  expect(bad).toEqual([]);
});
