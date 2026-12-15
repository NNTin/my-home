export function keepModuleFactory(scope: object): void {
  let factory: unknown;
  Object.defineProperty(scope, 'ModuleFactory', {
    configurable: true,
    enumerable: true,
    get: () => factory,
    set: (value: unknown) => {
      if (value !== undefined) factory = value;
    },
  });
}
