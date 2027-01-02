import { typeId, TypeId } from '@my-home/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScope, type Scope } from '../scope/scope';
import { guardUnsavedEdits } from './navigationGuard';
import {
  href,
  keptQuery,
  Link,
  navigate,
  parseRoute,
  useRestoredScroll,
  useRoute,
  type Route,
} from '.';

afterEach(() => window.history.replaceState(null, '', '/'));

describe('parseRoute', () => {
  it.each<[string, Route]>([
    ['/', { page: 'viewer' }],
    ['', { page: 'viewer' }],
    ['/catalog', { page: 'catalog' }],
    ['/catalog/pets/cat.chili', { page: 'pet', model: 'cat.chili' }],
    ['/catalog/people/ada', { page: 'person', model: 'person.ada' }],
    ['/catalog/', { page: 'catalog' }],
    [
      '/catalog/furniture/furniture.bed',
      { page: 'piece', kind: 'furniture', typeId: typeId('furniture.bed') },
    ],
    [
      '/catalog/furniture/furniture.bed/',
      { page: 'piece', kind: 'furniture', typeId: typeId('furniture.bed') },
    ],
    [
      '/catalog/openings/window.tilt-turn',
      { page: 'piece', kind: 'openings', typeId: typeId('window.tilt-turn') },
    ],
    [
      '/catalog/openings/gate.swing',
      { page: 'piece', kind: 'openings', typeId: typeId('gate.swing') },
    ],
    [
      '/catalog/furniture/furniture%2Ebed',
      { page: 'piece', kind: 'furniture', typeId: typeId('furniture.bed') },
    ],
    [
      '/catalog/%66urniture/furniture.bed',
      { page: 'piece', kind: 'furniture', typeId: typeId('furniture.bed') },
    ],
    [
      '/catalog/furniture/furniture.throne',
      { page: 'piece', kind: 'furniture', typeId: TypeId.parse('furniture.throne') },
    ],
    [
      '/catalog/openings/furniture.bed',
      { page: 'piece', kind: 'openings', typeId: typeId('furniture.bed') },
    ],
    [
      '/catalog/outdoor/furniture.bed',
      { page: 'piece', kind: 'outdoor', typeId: typeId('furniture.bed') },
    ],
  ])('%s', (path, route) => expect(parseRoute(path)).toEqual(route));

  it.each([
    '/catalogue',
    '/catalog//',
    '/catalog/pets/furniture.bed',
    '/catalog/pets/cat.unknown',
    '/catalog/people/person.ada',
    '/catalog/people/bob',
    '/catalog/pets/ada',
    '/catalog/furniture',
    '/catalog/furniture/',
    '/catalog/furniture/Furniture.Bed',
    '/catalog/furniture/furniture.bed/extra',
    '/catalog/furniture/%E0%A4%A',
    '/index.html',
    '//',
    '/api/homes',
    'catalog',
    'catalog/catalog',
    'x/connect/allow',
  ])('%s is not found', (path) => expect(parseRoute(path)).toEqual({ page: 'not-found' }));
});

describe('href', () => {
  it('builds the paths, with the query', () => {
    expect(href({ page: 'viewer' })).toBe('/');
    expect(href({ page: 'catalog' }, { home: 'mock-home' })).toBe('/catalog?home=mock-home');
    expect(
      href({ page: 'piece', kind: 'openings', typeId: typeId('window.casement') }, { home: '' }),
    ).toBe('/catalog/openings/window.casement');
    expect(href({ page: 'not-found' })).toBe('/');
  });

  it('keeps ?home= and drops the viewer’s own parameters', () => {
    expect(keptQuery('?home=a%20b&walk=first&panel=view&sheet=full&hints=off')).toEqual({
      home: 'a b',
    });
    expect(keptQuery('?walk=third')).toEqual({});
    expect(href({ page: 'viewer' }, keptQuery('?home=tiny&walk=first'))).toBe('/?home=tiny');
  });

  it('round-trips through parseRoute', () => {
    const route: Route = { page: 'piece', kind: 'furniture', typeId: typeId('furniture.wardrobe') };
    expect(parseRoute(new URL(href(route, { home: 'x' }), 'http://h').pathname)).toEqual(route);
  });
});

function Where() {
  const route = useRoute();
  return <p data-testid="where">{JSON.stringify(route)}</p>;
}
const where = () => JSON.parse(screen.getByTestId('where').textContent) as Route;

describe('navigation', () => {
  it('navigate pushes or replaces history entries and updates useRoute', () => {
    render(<Where />);
    const length = window.history.length;
    act(() => navigate('/catalog?home=mock-home'));
    expect(where()).toEqual({ page: 'catalog' });
    expect(window.location.search).toBe('?home=mock-home');
    expect(window.history.length).toBe(length + 1);

    act(() => navigate('/catalog/furniture/furniture.bed', { replace: true }));
    expect(where()).toMatchObject({ page: 'piece', typeId: typeId('furniture.bed') });
    expect(window.history.length).toBe(length + 1);

    act(() => navigate('/catalog/furniture/furniture.bed'));
    expect(window.history.length).toBe(length + 1);
  });

  it('follows the back and forward buttons (popstate)', () => {
    render(<Where />);
    act(() => {
      window.history.pushState(null, '', '/catalog');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(where()).toEqual({ page: 'catalog' });
    act(() => {
      window.history.replaceState(null, '', '/nowhere');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(where()).toEqual({ page: 'not-found' });
  });
});

describe('scroll positions in history entries', () => {
  function Page() {
    useRestoredScroll();
    return null;
  }
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('keeps the scroll of the page left, and puts it back when that page is back', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState({ other: 1 }, '', '/catalog');
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true });
    navigate('/catalog/furniture/furniture.bed');
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(window.history.state).toBeNull();
    window.history.replaceState({ scrollY: 12 }, '');
    navigate('/catalog/furniture/furniture.bed?p=x', { replace: true });
    expect(window.history.state).toEqual({ scrollY: 12 });

    window.history.back();
    const heard = createScope();
    return new Promise<void>((resolve) => {
      heard.listen(
        window,
        'popstate',
        () => {
          expect(window.location.pathname).toBe('/catalog');
          expect(window.history.state).toEqual({ other: 1, scrollY: 640 });
          scrollTo.mockClear();
          render(<Page />);
          expect(scrollTo).toHaveBeenCalledWith({ top: 640 });
          resolve();
        },
        { once: true },
      );
    });
  });

  it('leaves a page without a saved position where it is', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', '/catalog');
    render(<Page />);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('Link', () => {
  const link = () => screen.getByRole('link', { name: 'Catalogue' });
  let leftToBrowser: boolean[] = [];
  const record = (e: Event) => {
    leftToBrowser.push(!e.defaultPrevented);
    e.preventDefault();
  };
  let recording: Scope;
  beforeEach(() => {
    leftToBrowser = [];
    recording = createScope();
    recording.listen(document, 'click', record);
  });
  afterEach(() => recording.end());

  it('is a real link', () => {
    render(<Link to="/catalog?home=x">Catalogue</Link>);
    expect(link()).toHaveAttribute('href', '/catalog?home=x');
  });

  it('navigates without a reload on a plain left click', () => {
    const onClick = vi.fn();
    render(
      <>
        <Link to="/catalog?home=x" onClick={onClick}>
          Catalogue
        </Link>
        <Where />
      </>,
    );
    act(() => void fireEvent.click(link()));
    expect(leftToBrowser).toEqual([false]);
    expect(onClick).toHaveBeenCalledOnce();
    expect(where()).toEqual({ page: 'catalog' });
    expect(window.location.search).toBe('?home=x');
  });

  it.each([
    ['ctrl', { ctrlKey: true }],
    ['meta', { metaKey: true }],
    ['shift', { shiftKey: true }],
    ['alt', { altKey: true }],
    ['middle button', { button: 1 }],
  ])('leaves a %s click to the browser', (_name, init) => {
    render(<Link to="/catalog">Catalogue</Link>);
    link().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    expect(leftToBrowser).toEqual([true]);
    expect(window.location.pathname).toBe('/');
  });

  it('leaves target=_blank, other origins and handled clicks to the browser', () => {
    render(
      <>
        <Link to="/catalog" target="_blank">
          Catalogue
        </Link>
        <Link to="https://example.org/catalog">Elsewhere</Link>
        <Link to="/catalog" onClick={(e) => e.preventDefault()}>
          Handled
        </Link>
      </>,
    );
    fireEvent.click(link());
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    fireEvent.click(screen.getByRole('link', { name: 'Handled' }));
    expect(leftToBrowser).toEqual([true, true, false]);
    expect(window.location.pathname).toBe('/');
  });
});

describe('unsaved edits guard', () => {
  it('opens the review for a page change and lets query or hash changes through', () => {
    const review = vi.fn();
    const release = guardUnsavedEdits(review);
    window.history.replaceState(null, '', '/');
    navigate('/?home=other');
    expect(window.location.search).toBe('?home=other');
    navigate('/?home=other#plan');
    expect(window.location.hash).toBe('#plan');
    expect(review).not.toHaveBeenCalled();
    navigate('/catalog');
    expect(window.location.pathname).toBe('/');
    expect(review).toHaveBeenCalledOnce();
    release();
    navigate('/catalog');
    expect(window.location.pathname).toBe('/catalog');
  });
});
