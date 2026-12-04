import type { ReactNode } from 'react';
import type { Provider } from './providers';

const GLYPHS: Record<Provider['id'], ReactNode> = {
  claude: (
    <>
      <path
        className="tone"
        d="M16 2.8 L17.8 9.9 L22.2 7.7 L20.1 12.5 L27.2 10.2 L22.3 15.1 L25.4 17.7 L20.9 18.2 L26.9 24.2 L19.5 21.4 L18.5 26.5 L16 21.4 L12.6 27.5 L12.5 21.4 L8.7 22.7 L11.1 18.2 L3 16.9 L9.7 15.1 L5.6 11.9 L11.9 12.5 L9.5 5.5 L14.2 9.9Z"
      />
      <circle className="paper" cx="16" cy="15.8" r="2.6" />
    </>
  ),
  chatgpt: (
    <>
      <path
        className="tone"
        d="M11 4.5 h5.5 a6.5 6.5 0 0 1 0 13 H12 l-4.5 3.5 v-4.2 A6.5 6.5 0 0 1 11 4.5Z"
      />
      <path
        className="paper"
        d="M16.5 12 h4.5 a6.5 6.5 0 0 1 3.5 12 v4.5 l-4.5 -3.5 H16.5 a6.5 6.5 0 0 1 0 -13Z"
      />
      <path
        className="line"
        d="M11 4.5 h5.5 a6.5 6.5 0 0 1 0 13 H12 l-4.5 3.5 v-4.2 A6.5 6.5 0 0 1 11 4.5Z"
      />
    </>
  ),
  gemini: (
    <>
      <path
        className="tone"
        d="M16 2.5 C16.9 10.6 20.6 15 29.5 16 C20.6 17 16.9 21.4 16 29.5 C15.1 21.4 11.4 17 2.5 16 C11.4 15 15.1 10.6 16 2.5Z"
      />
      <path className="paper" d="M16 2.5 C16.9 10.6 20.6 15 29.5 16 L16 16Z" />
      <path
        className="line"
        d="M16 2.5 C16.9 10.6 20.6 15 29.5 16 C20.6 17 16.9 21.4 16 29.5 C15.1 21.4 11.4 17 2.5 16 C11.4 15 15.1 10.6 16 2.5Z M16 16 L29.5 16 M16 16 L16 2.5"
      />
    </>
  ),
  copilot: (
    <>
      <path className="tone" d="M3.5 24.5 L13 6 L19.5 6 L10 24.5Z" />
      <path className="paper" d="M13 6 L19.5 6 L23 12.5 L16.5 12.5Z" />
      <path className="tone" d="M16.5 12.5 L23 12.5 L28.5 26 L22 26Z" />
    </>
  ),
  other: (
    <>
      <path className="line" d="M16 21.5 V24.5 Q16 28.5 20.5 28.5 H28" />
      <rect className="paper" x="11.5" y="3" width="3" height="7" rx="1" />
      <rect className="paper" x="17.5" y="3" width="3" height="7" rx="1" />
      <path
        className="tone"
        d="M8.5 10 H23.5 V15 A6.5 6.5 0 0 1 17 21.5 H15 A6.5 6.5 0 0 1 8.5 15Z"
      />
    </>
  ),
};

export function ProviderIcon({ id }: { id: Provider['id'] }) {
  return (
    <svg
      className="connect-provider-icon"
      data-icon={id}
      viewBox="0 0 32 32"
      width="28"
      height="28"
      aria-hidden="true"
      focusable="false"
    >
      {GLYPHS[id]}
    </svg>
  );
}
