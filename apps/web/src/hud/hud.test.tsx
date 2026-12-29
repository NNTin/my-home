import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FALLBACKS, installFallback } from './fallback';
import { createScope } from '../scope/scope';
import { pass, fakeTime } from '../test/time';
import { SkBadge } from './SkBadge';
import { SkButton, type SkButtonHandle } from './SkButton';
import { SkCard } from './SkCard';
import { SkCheckbox } from './SkCheckbox';
import { SkFold } from './SkFold';
import { SkIconButton } from './SkIconButton';
import { SkInput } from './SkInput';
import { SkPanel } from './SkPanel';
import { SkSegmented } from './SkSegmented';
import { SkSlider } from './SkSlider';
import { SkTabs } from './SkTabs';
import { SkToggle } from './SkToggle';
import { unnamedControls } from '../test/unnamedControls';
import { SkNotice, SkToast, type SkToastHandle } from './SkToast';

fakeTime();

describe('the fallback', () => {
  it('stands in for every HUD tag, and leaves a defined one alone', () => {
    for (const tag of Object.keys(FALLBACKS)) expect(customElements.get(tag), tag).toBeDefined();
    expect(installFallback()).toEqual([]);
  });
});

describe('SkButton, made here: label, pressed, href', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('is named by its label when the text is shorter, and is a toggle when given pressed', () => {
    const { rerender } = render(
      <SkButton aria-label="Photos (3)" pressed={false}>
        Photos
      </SkButton>,
    );
    expect(screen.getByRole('button', { name: 'Photos (3)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    rerender(
      <SkButton aria-label="Photos (3)" pressed>
        Photos
      </SkButton>,
    );
    expect(screen.getByRole('button', { name: 'Photos (3)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('is a plain button, not a toggle, without pressed', () => {
    render(<SkButton>Walk</SkButton>);
    expect(screen.getByRole('button', { name: 'Walk' })).not.toHaveAttribute('aria-pressed');
  });

  it('with href is a link, and a plain click goes through the router', () => {
    render(
      <SkButton variant="secondary" href="/catalog">
        Catalogue
      </SkButton>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Catalogue' }));
    expect(window.location.pathname).toBe('/catalog');
  });

  it('with document navigation leaves the click to the browser: a download is no page of the app', () => {
    render(
      <SkButton href="/downloads/android/latest.apk" navigation="document">
        Download
      </SkButton>,
    );
    const link = screen.getByRole('link', { name: 'Download' });
    expect(link.getAttribute('href')).toBe('/downloads/android/latest.apk');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    const stay = createScope();
    let takenByTheApp: boolean | undefined;
    stay.listen(window, 'click', (event) => {
      takenByTheApp = event.defaultPrevented;
      event.preventDefault();
    });
    link.dispatchEvent(click);
    stay.end();
    expect(takenByTheApp).toBe(false);
    expect(window.location.pathname).toBe('/');
  });
});

describe('SkIconButton', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('is a button named by its label, its icon decoration', () => {
    const onClick = vi.fn();
    render(<SkIconButton label="Rotate left" icon="rotate-left" dir="ccw" onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Rotate left' });
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('is a toggle with pressed, and a link with href', () => {
    render(
      <>
        <SkIconButton label="Photos on the map" icon="photos" pressed />
        <SkIconButton label="Catalogue" icon="catalogue" href="/catalog" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Photos on the map' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Catalogue' }));
    expect(window.location.pathname).toBe('/catalog');
  });
});

describe('the clear appearance', () => {
  it('reaches the elements as attributes; the control and its name stay', () => {
    render(
      <>
        <SkIconButton
          label="Views"
          icon="view"
          size="compact"
          appearance="clear"
          tone="light"
          backing
        />
        <SkButton size="compact" appearance="clear">
          Walk
        </SkButton>
      </>,
    );
    const views = screen.getByRole('button', { name: 'Views' });
    expect(views).toHaveAttribute('appearance', 'clear');
    expect(views).toHaveAttribute('tone', 'light');
    expect(views).toHaveAttribute('backing');
    expect(screen.getByRole('button', { name: 'Walk' })).toHaveAttribute('appearance', 'clear');
  });
});

describe('SkBadge', () => {
  it('is a status while shown, gone while not, and an alert when it warns', () => {
    const { rerender } = render(<SkBadge shown={false}>Saving…</SkBadge>);
    expect(screen.queryByRole('status')).toBeNull();
    rerender(<SkBadge shown>Saving…</SkBadge>);
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    rerender(
      <SkBadge shown kind="warn">
        Offline: changes kept on this phone
      </SkBadge>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Offline');
  });

  it("keeps the page's role and name, and its data attributes", () => {
    render(
      <SkBadge shown role="status" aria-label="Status" data-render="x">
        Saved
      </SkBadge>,
    );
    expect(screen.getByRole('status', { name: 'Status' })).toHaveAttribute('data-render', 'x');
  });

  it('a count is decoration without a label', () => {
    render(<SkBadge shown count={3} />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('SkButton', () => {
  it('is a button named by its label, clicked by pointer, Space and Enter', () => {
    const onClick = vi.fn();
    const done = createRef<SkButtonHandle>();
    render(
      <SkButton className="walk" onClick={onClick} ref={done}>
        Walk
      </SkButton>,
    );
    const button = screen.getByRole('button', { name: 'Walk' });
    expect(button).toHaveClass('walk');
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: ' ' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(3);
    expect(() => done.current?.done()).not.toThrow();
  });

  it('does nothing while disabled', () => {
    const onClick = vi.fn();
    render(
      <SkButton disabled onClick={onClick}>
        Walk
      </SkButton>,
    );
    const button = screen.getByRole('button', { name: 'Walk' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('SkCheckbox', () => {
  it('ticks by click and Space, and says so; checked from code dispatches nothing', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SkCheckbox checked={false} onChange={onChange}>
        Terrain
      </SkCheckbox>,
    );
    const box = screen.getByRole('checkbox', { name: 'Terrain' });
    fireEvent.click(box);
    expect(onChange).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(box, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith(false);
    rerender(
      <SkCheckbox checked onChange={onChange}>
        Terrain
      </SkCheckbox>,
    );
    expect(box).toBeChecked();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('SkSlider', () => {
  it('is a slider named by its label; the arrow keys move it by its step', () => {
    const onChange = vi.fn();
    render(
      <SkSlider
        label="Cut at"
        value={1.2}
        min={0}
        max={3}
        step={0.05}
        unit=" m"
        onChange={onChange}
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Cut at' });
    expect(slider).toHaveAttribute('aria-valuenow', '1.2');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(1.25);
    fireEvent.keyDown(slider, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith(3);
  });

  it('shows its name and its value with the unit, rounded to its step, and follows a drag', () => {
    const { container } = render(
      <SkSlider label="Cut at" value={7 / 3} min={0} max={3} step={0.05} unit=" m" />,
    );
    const words = () => container.querySelector('.sk-slider-words')?.textContent;
    expect(words()).toBe('Cut at2.33 m');
    expect(container.querySelector('.sk-slider-words')).toHaveAttribute('aria-hidden', 'true');
    const slider = screen.getByRole('slider', { name: 'Cut at' });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(words()).toBe('Cut at3 m');
    expect(unnamedControls(container)).toEqual([]);
  });

  it('shows the value in its own words and reads them out after its name', () => {
    const { container } = render(
      <SkSlider label="Exposure" value={0.5} unit=" EV" text={(v) => `+${v} EV`} />,
    );
    expect(container.querySelector('.sk-slider-value')?.textContent).toBe('+0.5 EV');
    expect(screen.getByRole('slider', { name: 'Exposure, +0.5 EV' })).toBeInTheDocument();
  });

  it('without a head is the bare slider, and the test of visible words names it', () => {
    const { container } = render(<SkSlider head={false} label="Turn" value={3} />);
    expect(container.querySelector('.sk-slider-row')).toBeNull();
    expect(unnamedControls(container)).toEqual(['sakuga-slider "Turn"']);
  });
});

describe('SkToggle', () => {
  it('shows its label as its words when it has no other, and they flip it', () => {
    const onChange = vi.fn();
    const { container } = render(<SkToggle label="Shadows" checked={false} onChange={onChange} />);
    const words = container.querySelector('.sk-toggle-words');
    if (!words) throw new Error('no words');
    expect(words.textContent).toBe('Shadows');
    expect(unnamedControls(container)).toEqual([]);
    fireEvent.click(words);
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
});

describe('SkInput', () => {
  it('is a text box named by its label, its value set from code', () => {
    const onInput = vi.fn();
    const { rerender } = render(
      <SkInput label="Search the catalogue" type="search" value="" onInput={onInput} />,
    );
    const input = screen.getByRole('searchbox', { name: 'Search the catalogue' });
    fireEvent.input(input, { target: { value: 'sofa' } });
    expect(onInput).toHaveBeenLastCalledWith('sofa');
    rerender(<SkInput label="Search the catalogue" type="search" value="bed" onInput={onInput} />);
    expect(input).toHaveValue('bed');
    expect(onInput).toHaveBeenCalledTimes(1);
  });
});

describe('SkTabs', () => {
  const tabs = [
    { value: 'photos', label: 'Photos' },
    { value: 'requests', label: 'Requests' },
  ];

  it('is a tab list; click and the arrow keys choose; the value from code moves it quietly', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SkTabs label="Photos panel" tabs={tabs} value="photos" onChange={onChange} />,
    );
    expect(screen.getByRole('tablist', { name: 'Photos panel' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Photos' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Requests' }));
    expect(onChange).toHaveBeenLastCalledWith('requests');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Requests' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('photos');
    rerender(<SkTabs label="Photos panel" tabs={tabs} value="requests" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: 'Requests' })).toHaveAttribute('aria-selected', 'true');
    expect(onChange).toHaveBeenCalledTimes(2);
    rerender(
      <SkTabs
        label="Photos panel"
        tabs={[...tabs, { value: 'map', label: 'Map' }]}
        value="requests"
        onChange={onChange}
      />,
    );
    await act(async () => {});
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });
});

describe('SkToast', () => {
  it('shows its message in a status region, and hides', () => {
    const toast = createRef<SkToastHandle>();
    render(<SkToast ref={toast} />);
    act(() => toast.current?.show('Not found in this home'));
    expect(screen.getByRole('status')).toHaveTextContent('Not found in this home');
    act(() => toast.current?.hide());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is an alert when it warns: SkNotice shows each new message', () => {
    const { rerender } = render(<SkNotice notice={undefined} />);
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<SkNotice notice={{ message: 'The image could not be saved' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The image could not be saved');
  });
});

describe('the containers', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('SkPanel is a region named by its label, a note complementary; arriving, it is shown after its first render', () => {
    render(
      <>
        <SkPanel label="Photos" arrive>
          <p>Six photos</p>
        </SkPanel>
        <SkPanel label="Perf readout" kind="note" />
      </>,
    );
    expect(screen.getByRole('region', { name: 'Photos' })).toHaveTextContent('Six photos');
    expect(screen.getByRole('complementary', { name: 'Perf readout' })).toBeInTheDocument();
  });

  it('SkFold is a group named by its title; its summary opens and closes it', () => {
    const onClick = vi.fn();
    render(
      <SkFold title="Outdoor" note="4 of 4 shown">
        <SkButton onClick={onClick}>Hide all</SkButton>
      </SkFold>,
    );
    const fold = screen.getByRole('group', { name: 'Outdoor' });
    expect(fold).not.toHaveAttribute('open');
    expect(fold).toHaveTextContent('4 of 4 shown');
    const summary = screen.getByRole('button', { name: 'Outdoor' });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(summary);
    expect(fold).toHaveAttribute('open');
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Hide all' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(fold).toHaveAttribute('open');
    fireEvent.keyDown(summary, { key: 'Enter' });
    expect(fold).not.toHaveAttribute('open');
  });

  it('SkCard is a link named by its label and described, its click through the router; else a toggle button', () => {
    const onClick = vi.fn();
    render(
      <>
        <SkCard href="/catalog/furniture/bed" label="Bed, 1 use" description="A double bed">
          Bed
        </SkCard>
        <SkCard label="Armchair" selected={false} onClick={onClick}>
          Armchair
        </SkCard>
      </>,
    );
    const bed = screen.getByRole('link', { name: 'Bed, 1 use' });
    expect(bed).toHaveAccessibleDescription('A double bed');
    fireEvent.click(bed);
    expect(window.location.pathname).toBe('/catalog/furniture/bed');
    const armchair = screen.getByRole('button', { name: 'Armchair' });
    expect(armchair).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(armchair);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('SkSegmented: the app owns the choice', () => {
  it('goes back to the app’s value when the app does not take a pick', async () => {
    const onChange = vi.fn();
    render(
      <SkSegmented
        label="Camera mode"
        options={[
          { value: 'sensors', label: 'Sensors' },
          { value: 'manual', label: 'Manual' },
        ]}
        value="manual"
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Sensors' }));
    expect(onChange).toHaveBeenCalledWith('sensors');
    await act(() => pass(0));
    expect(screen.getByRole('radio', { name: 'Manual' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('SkButton as a disclosure', () => {
  it('says aria-expanded, not aria-pressed', () => {
    const { rerender } = render(
      <SkButton expanded={false} onClick={() => {}}>
        More
      </SkButton>,
    );
    const button = screen.getByRole('button', { name: 'More' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-pressed');
    rerender(
      <SkButton expanded onClick={() => {}}>
        More
      </SkButton>,
    );
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });
});
