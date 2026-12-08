import type { HomeModel } from '@my-home/shared';
import type { LayoutOperation } from '@my-home/shared/layout';
import { useMemo, useState } from 'react';
import { appendOperation, previewOf, refusalOf } from './operationDraft';

const NOT_LOADED = 'The saved layout is not loaded';

export function useOperationDraft(model: HomeModel | undefined) {
  const [operations, setOperations] = useState<LayoutOperation[]>([]);
  const [gesture, setGesture] = useState<LayoutOperation>();
  const staged = useMemo(() => model && previewOf(model, operations), [model, operations]);
  const after = useMemo(
    () =>
      model && staged && gesture ? previewOf(model, appendOperation(operations, gesture)) : staged,
    [model, staged, operations, gesture],
  );
  const check = (operation: LayoutOperation) =>
    model ? refusalOf(model, operations, operation) : NOT_LOADED;
  return {
    operations,
    setOperations,
    setGesture,
    staged: staged?.model,
    after: after?.model,
    issues: staged?.issues ?? [],
    check,
    apply(operation: LayoutOperation) {
      const refusal = check(operation);
      if (!refusal) setOperations((current) => appendOperation(current, operation));
      return refusal;
    },
    undo: () => setOperations((current) => current.slice(0, -1)),
    commit: (operation: LayoutOperation) =>
      setOperations((current) => appendOperation(current, operation)),
  };
}
