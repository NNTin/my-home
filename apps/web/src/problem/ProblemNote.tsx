import { useState } from 'react';
import { SkButton } from '../hud/SkButton';
import type { Problem } from './problem';

export interface ProblemNoteProps {
  problem: Problem;
  className?: string;
  role?: 'alert' | 'status' | 'none';
}

export function ProblemNote({ problem, className, role = 'alert' }: ProblemNoteProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className ? `problem ${className}` : 'problem'}>
      <p role={role === 'none' ? undefined : role}>{problem.sentence}</p>
      {problem.details !== undefined && (
        <>
          <SkButton
            size="compact"
            className="problem-more"
            expanded={open}
            onClick={() => setOpen((was) => !was)}
          >
            Details
          </SkButton>
          <code className="problem-details" hidden={!open}>
            {problem.details}
          </code>
        </>
      )}
    </div>
  );
}
