import type { LayoutOperation, LayoutProposal } from '@my-home/shared/layout';

function label(operation: LayoutOperation) {
  if ('wallId' in operation && operation.kind === 'moveWall') return `Wall ${operation.wallId}`;
  if ('openingId' in operation) return `Opening ${operation.openingId}`;
  return operation.kind;
}

export function ArEvidence({ proposal }: { proposal: LayoutProposal | undefined }) {
  if (proposal?.source.kind !== 'ar') return null;
  const [summary] = proposal.source.evidence ?? [];
  const notes = proposal.operations.flatMap((operation) =>
    'note' in operation && operation.note ? [`${label(operation)}: ${operation.note}`] : [],
  );
  return (
    <ul className="layout-consequences" aria-label="AR evidence">
      {summary && <li>From AR walks: {summary}</li>}
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}
