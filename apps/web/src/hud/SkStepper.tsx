import { createElement } from 'react';

export interface SkStepperProps {
  step: number;
  total: number;
  label?: string;
  size?: 'compact';
  className?: string;
}

export function SkStepper({ step, total, label, size, className }: SkStepperProps) {
  return createElement('sakuga-stepper', { step, total, label, size, className });
}
