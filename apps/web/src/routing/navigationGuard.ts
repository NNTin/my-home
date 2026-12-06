let reviewUnsaved: (() => void) | undefined;

export function guardUnsavedEdits(review: () => void) {
  reviewUnsaved = review;
  return () => {
    if (reviewUnsaved === review) reviewUnsaved = undefined;
  };
}

export function canLeaveEdits() {
  if (!reviewUnsaved) return true;
  reviewUnsaved();
  return false;
}
