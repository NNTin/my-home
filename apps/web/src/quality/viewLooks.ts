import { useCeilingLights } from './ceilingLights';
import { usePlanColours } from './planColours';

export interface Looks {
  planColours: boolean;
  ceilingLights: boolean;
}

export const PLAIN_LOOKS: Looks = { planColours: false, ceilingLights: true };

export interface ViewLooks extends Looks {
  onPlanColours(on: boolean): void;
  onCeilingLights(on: boolean): void;
}

export function useViewLooks(): ViewLooks {
  const [planColours, onPlanColours] = usePlanColours();
  const [ceilingLights, onCeilingLights] = useCeilingLights();
  return { planColours, onPlanColours, ceilingLights, onCeilingLights };
}
