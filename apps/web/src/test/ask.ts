import { fireEvent, screen, within } from '@testing-library/react';

export const asked = () => screen.getByRole('alertdialog');

export const answer = (name: string) =>
  fireEvent.click(within(asked()).getByRole('button', { name }));
