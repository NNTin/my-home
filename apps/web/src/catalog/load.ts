let loading: Promise<void> | undefined;

async function fetched(): Promise<void> {
  try {
    await import('../catalog-pieces/catalog-pieces');
  } catch (error) {
    loading = undefined;
    throw error;
  }
}

export function loadPieces(): Promise<void> {
  loading ??= fetched();
  return loading;
}
