import { Suspense, use, type ComponentProps } from 'react';

type Controls = typeof import('../panels/param-controls');

async function load(): Promise<Controls> {
  const loaded = await import('../panels/param-controls');
  Reflect.set(controls, 'status', 'fulfilled');
  Reflect.set(controls, 'value', loaded);
  return loaded;
}

const controls: Promise<Controls> = load();

export const controlsLoaded: Promise<unknown> = controls;

type Props = ComponentProps<Controls['BasicControl']>;

function Loaded(props: Props) {
  const { BasicControl: Control } = use(controls);
  return <Control {...props} />;
}

export function BasicControl(props: Props) {
  return (
    <Suspense fallback={null}>
      <Loaded {...props} />
    </Suspense>
  );
}
