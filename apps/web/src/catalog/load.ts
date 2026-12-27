let loading: Promise<void> | undefined;
let typesLoading: Promise<void> | undefined;

async function fetched(): Promise<void> {
  try {
    await Promise.all([import('../catalog-pieces/catalog-pieces'), loadTypes()]);
  } catch (error) {
    loading = undefined;
    throw error;
  }
}

async function typesFetched(): Promise<void> {
  try {
    await import('../catalog-pieces/catalog-types');
  } catch (error) {
    typesLoading = undefined;
    throw error;
  }
}

export function loadPieces(): Promise<void> {
  loading ??= fetched();
  return loading;
}

export function loadTypes(): Promise<void> {
  typesLoading ??= typesFetched();
  return typesLoading;
}
