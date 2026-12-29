export function unnamedControls(root: ParentNode): string[] {
  return [...root.querySelectorAll('sakuga-slider, sakuga-toggle')].flatMap((control) => {
    const slider = control.localName === 'sakuga-slider';
    const row = control.closest(slider ? '.sk-slider-row' : '.sk-toggle-row');
    const read = (part: string) => row?.querySelector(part)?.textContent?.trim() ?? '';
    const shown = slider
      ? read('.sk-slider-name') !== '' && read('.sk-slider-value') !== ''
      : read('.sk-toggle-words') !== '';
    return shown ? [] : [`${control.localName} "${control.getAttribute('label') ?? ''}"`];
  });
}
