import { useRef } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkToast, type SkToastHandle } from '../hud/SkToast';

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function CopyLine({ label, value }: { label: string; value: string }) {
  const toast = useRef<SkToastHandle>(null);
  const copy = async () => {
    const copied = await copyText(value);
    toast.current?.show(copied ? 'Copied' : 'Select the text and copy it by hand');
  };
  return (
    <div className="connect-copy">
      <code className="connect-copy-value" aria-label={label} tabIndex={0}>
        {value}
      </code>
      <SkButton
        size="compact"
        variant="secondary"
        aria-label={`Copy: ${label}`}
        onClick={() => void copy()}
      >
        Copy
      </SkButton>
      <SkToast ref={toast} duration={2} />
    </div>
  );
}
