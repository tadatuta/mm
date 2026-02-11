import type { Session } from '../services/database';
import type { ExpertRole } from './expert';

export type SessionState = 'WAITING_FOR_PROBLEM' | 'APPROVING_EXPERTS' | 'DISCUSSION' | 'COMPLETED';

export type SessionTransition =
  | 'RESET'
  | 'REQUEST_CLARIFICATION'
  | 'EXPERTS_PROPOSED'
  | 'REFINE_EXPERTS'
  | 'APPROVE_EXPERTS'
  | 'NEXT_TURN'
  | 'SELECT_EXPERT'
  | 'USER_MESSAGE'
  | 'FINISH_SESSION'
  | 'REOPEN_SESSION';

export interface SessionContext {
  state: SessionState;
  experts: ExpertRole[];
  problem?: string;
  currentExpertIndex?: number;
}

const SESSION_STATES: SessionState[] = [
  'WAITING_FOR_PROBLEM',
  'APPROVING_EXPERTS',
  'DISCUSSION',
  'COMPLETED',
];

const TRANSITION_MAP: Record<SessionState, Partial<Record<SessionTransition, SessionState>>> = {
  WAITING_FOR_PROBLEM: {
    RESET: 'WAITING_FOR_PROBLEM',
    REQUEST_CLARIFICATION: 'WAITING_FOR_PROBLEM',
    EXPERTS_PROPOSED: 'APPROVING_EXPERTS',
    REOPEN_SESSION: 'WAITING_FOR_PROBLEM',
  },
  APPROVING_EXPERTS: {
    RESET: 'WAITING_FOR_PROBLEM',
    REQUEST_CLARIFICATION: 'APPROVING_EXPERTS',
    EXPERTS_PROPOSED: 'APPROVING_EXPERTS',
    REFINE_EXPERTS: 'APPROVING_EXPERTS',
    APPROVE_EXPERTS: 'DISCUSSION',
    REOPEN_SESSION: 'APPROVING_EXPERTS',
  },
  DISCUSSION: {
    NEXT_TURN: 'DISCUSSION',
    SELECT_EXPERT: 'DISCUSSION',
    USER_MESSAGE: 'DISCUSSION',
    FINISH_SESSION: 'COMPLETED',
    REOPEN_SESSION: 'DISCUSSION',
  },
  COMPLETED: {
    REOPEN_SESSION: 'DISCUSSION',
    RESET: 'WAITING_FOR_PROBLEM',
  },
};

export const DEFAULT_SESSION_CONTEXT: SessionContext = {
  state: 'WAITING_FOR_PROBLEM',
  experts: [],
};

function isValidSessionState(value: unknown): value is SessionState {
  return typeof value === 'string' && SESSION_STATES.includes(value as SessionState);
}

function normalizeExperts(value: unknown): ExpertRole[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is ExpertRole => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Record<string, unknown>;
      return (
        typeof candidate.name === 'string' &&
        typeof candidate.description === 'string' &&
        typeof candidate.system_prompt === 'string'
      );
    })
    .map((expert) => ({ ...expert }));
}

export function parseSessionContext(rawContext?: string): SessionContext {
  if (!rawContext) {
    return { ...DEFAULT_SESSION_CONTEXT, experts: [] };
  }

  try {
    const parsed = JSON.parse(rawContext) as Record<string, unknown>;
    return {
      state: isValidSessionState(parsed.state) ? parsed.state : DEFAULT_SESSION_CONTEXT.state,
      experts: normalizeExperts(parsed.experts),
      problem: typeof parsed.problem === 'string' ? parsed.problem : undefined,
      currentExpertIndex:
        typeof parsed.currentExpertIndex === 'number' ? parsed.currentExpertIndex : undefined,
    };
  } catch {
    return { ...DEFAULT_SESSION_CONTEXT, experts: [] };
  }
}

export function getSessionContext(sessionDb: Session): SessionContext {
  return parseSessionContext(sessionDb.context);
}

export function serializeSessionContext(context: SessionContext): string {
  const normalized: SessionContext = {
    state: isValidSessionState(context.state) ? context.state : DEFAULT_SESSION_CONTEXT.state,
    experts: normalizeExperts(context.experts),
    problem: typeof context.problem === 'string' ? context.problem : undefined,
    currentExpertIndex:
      typeof context.currentExpertIndex === 'number' ? context.currentExpertIndex : undefined,
  };

  return JSON.stringify(normalized);
}

export function canTransition(state: SessionState, transition: SessionTransition): boolean {
  return Boolean(TRANSITION_MAP[state][transition]);
}

export function transitionState(state: SessionState, transition: SessionTransition): SessionState {
  const nextState = TRANSITION_MAP[state][transition];
  if (!nextState) {
    throw new Error(`Invalid session transition: ${state} -> ${transition}`);
  }
  return nextState;
}

export function applySessionTransition(
  context: SessionContext,
  transition: SessionTransition,
  patch: Partial<Omit<SessionContext, 'state'>> = {}
): SessionContext {
  const nextState = transitionState(context.state, transition);
  return {
    ...context,
    ...patch,
    experts: patch.experts ? normalizeExperts(patch.experts) : [...context.experts],
    state: nextState,
  };
}
