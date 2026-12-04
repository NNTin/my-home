import { useMemo, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkTabs } from '../hud/SkTabs';
import { useLayoutMode } from '../hud/useLayoutMode';
import { chunkLoaded } from '../published/states';
import { href, keptQuery, useDocumentTitle } from '../routing';
import { AccessTab } from './AccessTab';
import './connect.css';
import { Consent } from './Consent';
import { environmentOf } from './providers';
import { Setup } from './Setup';

chunkLoaded('connect-page');

const TABS = [
  { value: 'connect', label: 'Connect' },
  { value: 'access', label: 'AI access' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const layoutClass = (layout: ReturnType<typeof useLayoutMode>) =>
  layout === 'desktop' ? 'desktop' : `mobile ${layout}`;

export function ConnectContent() {
  const layout = useLayoutMode();
  const env = useMemo(() => environmentOf(window.location), []);
  const [tab, setTab] = useState<Tab>('connect');
  return (
    <div className={`connect-content ${layoutClass(layout)}`}>
      <SkTabs
        className="connect-tabs"
        label="Connect AI"
        tabs={TABS}
        value={tab}
        onChange={(value) => setTab(value as Tab)}
      />
      {tab === 'connect' ? <Setup env={env} /> : <AccessTab />}
    </div>
  );
}

export default function ConnectPage({ view }: { view: 'setup' | 'allow' }) {
  useDocumentTitle(view === 'allow' ? 'Grant access' : 'Connect AI');
  const layout = useLayoutMode();
  const env = useMemo(() => environmentOf(window.location), []);
  const home = keptQuery();
  return (
    <div className={`page connect-page ${layoutClass(layout)}`}>
      <header className="page-header">
        <SkButton className="page-back" variant="secondary" href={href({ page: 'viewer' }, home)}>
          ← Home
        </SkButton>
        <h1>{view === 'allow' ? 'Grant access' : 'Connect AI'}</h1>
      </header>
      <main className="page-main">
        {view === 'allow' ? <Consent env={env} /> : <ConnectContent />}
      </main>
    </div>
  );
}
