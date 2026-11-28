export function storedIfPossible(write: () => void): boolean {
  try {
    write();
    return true;
  } catch {
    return false;
  }
}
