// __tests__/moduleFixture.ts
/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ModuleKind, ScriptTarget, JsxEmit, transpileModule } from 'typescript';

/** Load one UI module with native boundaries replaced, without changing Node's module cache. */
export function loadSubject<T>(
  file: string, dependencies: Readonly<Record<string, unknown>>,
  globals: Readonly<Record<string, unknown>> = {},
): T {
  const filename = resolve(__dirname, '..', file);
  const localRequire = createRequire(filename);
  const output = transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ModuleKind.CommonJS, target: ScriptTarget.ES2022,
      jsx: JsxEmit.ReactJSX, esModuleInterop: true,
    },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  const requireDependency = (name: string) => Object.hasOwn(dependencies, name)
    ? dependencies[name] : localRequire(name);
  new Function('require', 'module', 'exports', ...Object.keys(globals), output)(
    requireDependency, loaded, loaded.exports, ...Object.values(globals),
  );
  return loaded.exports as T;
}

export function deferred() {
  let finish: () => void = () => undefined;
  const promise = new Promise<void>(resolvePromise => { finish = resolvePromise; });
  return { promise, finish };
}

export function loadThemeFixture() {
  const typography = loadSubject<typeof import('../src/theme/typography')>(
    'src/theme/typography.ts', {
      '../../assets/fonts/Pretendard-Regular.otf': 1,
      '../../assets/fonts/Pretendard-SemiBold.otf': 2,
      '../../assets/fonts/Pretendard-Bold.otf': 3,
    },
  );
  return loadSubject<typeof import('../src/theme')>('src/theme/index.ts', { './typography': typography });
}
