import { act } from '@testing-library/react';
import { setEditMode } from '../editMode/editMode';

export const enterEditMode = () => act(() => setEditMode(true));

export const leaveEditMode = () => act(() => setEditMode(false));
