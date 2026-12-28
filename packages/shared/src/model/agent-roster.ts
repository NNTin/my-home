import { z } from 'zod';

export const AGENT_SLOTS = 8;

export const AgentSlot = z.number().int().min(1).max(AGENT_SLOTS);
export type AgentSlot = z.infer<typeof AgentSlot>;

export const AGENT_ROLES = ['orchestrator', 'worker'] as const;
export const AgentRole = z.enum(AGENT_ROLES);
export type AgentRole = z.infer<typeof AgentRole>;

export const AGENT_ROSTER = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Flo', 'Gus', 'Hal'] as const;

export const rosterName = (slot: AgentSlot): string => AGENT_ROSTER[slot - 1] ?? `Agent ${slot}`;
