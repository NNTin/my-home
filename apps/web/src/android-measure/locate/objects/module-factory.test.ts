import { describe, expect, it } from 'vitest';
import { keepModuleFactory } from './module-factory';

interface Scope {
  ModuleFactory?: (() => string) | undefined;
}

function tasksVision(scope: Scope) {
  let evaluated = false;
  const importLoader = () => {
    if (evaluated) return;
    evaluated = true;
    scope.ModuleFactory = () => 'a wasm module';
  };
  return () => {
    importLoader();
    if (!scope.ModuleFactory) throw new Error('ModuleFactory not set.');
    const made = scope.ModuleFactory();
    scope.ModuleFactory = undefined;
    return made;
  };
}

describe('the module factory of MediaPipe in a module worker', () => {
  it('is gone for the second task, because a module loader is evaluated once', () => {
    const create = tasksVision({});
    expect(create()).toBe('a wasm module');
    expect(create).toThrow('ModuleFactory not set.');
  });

  it('is kept for every task once the worker keeps it', () => {
    const scope: Scope = {};
    keepModuleFactory(scope);
    const create = tasksVision(scope);
    expect([create(), create(), create()]).toEqual([
      'a wasm module',
      'a wasm module',
      'a wasm module',
    ]);
  });
});
