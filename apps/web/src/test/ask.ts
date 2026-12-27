import { fireEvent, screen, waitFor, within } from '@testing-library/react';

export const asked = () => screen.getByRole('alertdialog');

export const answer = (name: string) =>
  fireEvent.click(within(asked()).getByRole('button', { name }));

export async function discardPhoto(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  answer('Discard');
  await waitFor(() => {
    if (screen.queryByRole('region', { name: 'New photo' })) throw new Error('still open');
  });
}
