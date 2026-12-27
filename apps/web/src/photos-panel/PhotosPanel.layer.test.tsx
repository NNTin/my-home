import type { Photo, PhotoRequest } from '@my-home/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NO_FILTERS, type PhotoFilters } from '../photos/filters';
import { usePhotos } from '../photos/usePhotos';
import { fakePhotosApi } from '../test/fakePhotosApi';
import { testPhoto, testRequest } from '../test/fixtures';
import { PhotosPanel, type PhotosTab } from './PhotosPanel';

const sameMinute = ['05', '20', '20'].map((second, i) =>
  testPhoto({ id: `bath-${i + 1}`, takenAt: `2026-12-23T10:14:${second}.000Z` }),
);

async function gallery({
  photos = sameMinute,
  requests = [],
  filters: first = NO_FILTERS,
  tab: firstTab = 'photos',
}: {
  photos?: Photo[];
  requests?: PhotoRequest[];
  filters?: PhotoFilters;
  tab?: PhotosTab;
} = {}) {
  const api = fakePhotosApi({
    list: vi.fn(async () => ({ items: photos, total: photos.length })),
    requests: vi.fn().mockResolvedValue({ items: requests }),
    trash: vi.fn().mockResolvedValue({ photos: [], requests: [], retentionDays: 30 }),
  });
  function Gallery() {
    const store = usePhotos('mock-home', api);
    const [selectedId, onSelect] = useState<string | undefined>();
    const [filters, onFilters] = useState(first);
    const [tab, onTab] = useState<PhotosTab>(firstTab);
    return (
      <PhotosPanel
        photos={store}
        levels={[{ id: 'souterrain', name: 'Souterrain', elevation: -1.5 }]}
        tab={tab}
        onTab={onTab}
        selectedId={selectedId}
        onSelect={onSelect}
        filters={filters}
        onFilters={onFilters}
        viewing={false}
        onViewFromHere={() => undefined}
        overlay={{ on: false, opacity: 0.5 }}
        onOverlay={() => undefined}
        onClose={() => undefined}
      />
    );
  }
  render(<Gallery />);
  const panel = within(await screen.findByRole('region', { name: 'Photos' }));
  return panel;
}

const cards = () => [...document.querySelectorAll<HTMLElement>('.thumbnails sakuga-card')];

describe('the photos panel', () => {
  it('folds the filters away under one line, the photos right below it', async () => {
    const panel = await gallery();
    await vi.waitFor(() => expect(cards()).toHaveLength(3));
    const fold = panel.getByRole('group', { name: 'Filter' });
    expect(fold).not.toHaveAttribute('open');
    expect(fold.nextElementSibling).toHaveClass('thumbnails');
    expect(within(fold).getByLabelText('Room')).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('opens the fold and counts what is set when the filters come along', async () => {
    const panel = await gallery({ filters: { ...NO_FILTERS, tag: 'wall', from: '2026-12-01' } });
    const fold = panel.getByRole('group', { name: 'Filter · 2 set' });
    expect(fold).toHaveAttribute('open');
    fireEvent.click(within(fold).getByRole('button', { name: 'Clear filters' }));
    expect(panel.getByRole('group', { name: 'Filter' })).toHaveAttribute('open');
  });

  it('gives each of three photos of one minute a name of its own, and the same for its picture', async () => {
    await gallery();
    await vi.waitFor(() => expect(cards()).toHaveLength(3));
    const labels = cards().map((card) => card.getAttribute('label'));
    expect(new Set(labels).size).toBe(3);
    for (const label of labels) expect(label).toMatch(/^Hallway · /);
    const alts = cards().map((card) => card.querySelector('img')?.getAttribute('alt'));
    expect(new Set(alts).size).toBe(3);
    expect(alts.filter((alt) => /^Hallway, .*, photo [23] of 3$/.test(alt ?? ''))).toHaveLength(2);
  });

  it('opens a photo’s details over the list, and its ✕ gives the focus back to the thumbnail', async () => {
    const panel = await gallery();
    await vi.waitFor(() => expect(cards()).toHaveLength(3));
    const list = document.querySelector('.photos-list');
    const [, second] = cards();
    if (!list || !second) throw new Error('no list');
    fireEvent.click(second);
    const detail = panel.getByRole('group', { name: 'Photo details' });
    expect(list).toHaveAttribute('hidden');
    expect(detail.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(detail).getByLabelText('Pose')).toHaveTextContent(
      'Taken in the Hallway, 1.9 m above the floor, looking north.',
    );
    const actions = within(detail)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(actions.indexOf('View from here')).toBeLessThan(actions.indexOf('Delete'));
    expect(actions.at(-1)).toBe('Delete');

    fireEvent.click(within(detail).getByRole('button', { name: 'Close photo details' }));
    expect(panel.queryByRole('group', { name: 'Photo details' })).toBeNull();
    expect(list).not.toHaveAttribute('hidden');
    expect(document.activeElement).toBe(second);
  });

  it('sets a request’s first sentence in bold and the rest in the normal weight', async () => {
    const request = testRequest({
      reason: 'How wide is the window? Measure from the east wall to the frame.',
    });
    const panel = await gallery({ requests: [request], tab: 'requests' });
    const reason = await panel.findByText('How wide is the window?');
    expect(reason.tagName).toBe('STRONG');
    expect(reason.parentElement).toHaveTextContent(
      'How wide is the window? Measure from the east wall to the frame.',
    );
  });
});
