import { afterEach, describe, expect, it } from 'vitest';
import { chunkLoaded, publish, publishedStates, publisher, STATE_PREFIX } from './states';

const html = () => document.documentElement;

afterEach(() => {
  for (const { name } of [...html().attributes])
    if (name.startsWith(STATE_PREFIX)) html().removeAttribute(name);
});

describe('the published states', () => {
  it('are attributes of the root element, readable by a selector', () => {
    publish('view', 'settled');
    publish('boot', 'gone');
    expect(html().getAttribute('data-app-view')).toBe('settled');
    expect(document.querySelector('html[data-app-view="settled"][data-app-boot="gone"]')).toBe(
      html(),
    );
    expect(publishedStates()).toEqual({ view: 'settled', boot: 'gone', chunks: [] });
  });

  it('remove a state that is no longer known', () => {
    publish('figure', 'still');
    publish('figure', undefined);
    expect(html().hasAttribute('data-app-figure')).toBe(false);
  });

  it('let a publisher clear only the value it wrote', () => {
    const closing = publisher('map');
    const opening = publisher('map');
    closing.set('closed');
    opening.set('open');
    closing.clear();
    expect(publishedStates().map).toBe('open');
    opening.clear();
    expect(publishedStates().map).toBeUndefined();
  });

  it('list each loaded chunk once, for a word selector', () => {
    chunkLoaded('render-views');
    chunkLoaded('catalog-page');
    chunkLoaded('render-views');
    expect(html().getAttribute('data-app-chunks')).toBe('catalog-page render-views');
    expect(document.querySelector('html[data-app-chunks~="render-views"]')).toBe(html());
    expect(publishedStates().chunks).toEqual(['catalog-page', 'render-views']);
  });
});
