import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { publishedStates } from '../published/states';
import { Sheet, type SheetSnap } from './Sheet';

function Harness() {
  const [snap, setSnap] = useState<SheetSnap>('collapsed');
  return (
    <Sheet
      tabs={[{ id: 'view', label: 'View', icon: '👁' }]}
      active="view"
      onTab={() => {}}
      snap={snap}
      onSnap={setSnap}
      side={false}
    >
      <p>Content</p>
    </Sheet>
  );
}

const sheet = () => screen.getByRole('region', { name: 'Panels' });

describe('the sheet publishes', () => {
  it('its snap once it is there', () => {
    const { unmount } = render(<Harness />);
    expect(publishedStates().sheet).toBe('collapsed');
    fireEvent.click(screen.getByRole('button', { name: 'Open the panel' }));
    expect(publishedStates().sheet).toBe('half');
    unmount();
    expect(publishedStates().sheet).toBeUndefined();
  });

  it('moving while its spring holds a size, and the snap when it lets go', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open the panel' }));
    await act(async () => {
      sheet().style.height = '120px';
    });
    expect(publishedStates().sheet).toBe('moving');
    await act(async () => {
      sheet().style.height = '';
    });
    expect(publishedStates().sheet).toBe('half');
  });

  it('moving while a finger drags it', async () => {
    render(<Harness />);
    await act(async () => {
      sheet().toggleAttribute('dragging', true);
    });
    expect(publishedStates().sheet).toBe('moving');
    await act(async () => {
      sheet().toggleAttribute('dragging', false);
    });
    expect(publishedStates().sheet).toBe('collapsed');
  });
});
