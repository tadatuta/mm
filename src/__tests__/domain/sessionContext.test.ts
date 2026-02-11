import { describe, expect, it } from 'vitest';

import {
  applySessionTransition,
  canTransition,
  parseSessionContext,
  serializeSessionContext,
  transitionState,
} from '../../domain/sessionContext';

describe('sessionContext transitions', () => {
  it('allows WAITING_FOR_PROBLEM -> APPROVING_EXPERTS when experts are proposed', () => {
    const nextState = transitionState('WAITING_FOR_PROBLEM', 'EXPERTS_PROPOSED');
    expect(nextState).toBe('APPROVING_EXPERTS');
  });

  it('allows clarification questions while experts are being approved', () => {
    const nextState = transitionState('APPROVING_EXPERTS', 'REQUEST_CLARIFICATION');
    expect(nextState).toBe('APPROVING_EXPERTS');
  });

  it('allows DISCUSSION -> COMPLETED on finish', () => {
    expect(canTransition('DISCUSSION', 'FINISH_SESSION')).toBe(true);
    expect(transitionState('DISCUSSION', 'FINISH_SESSION')).toBe('COMPLETED');
  });

  it('throws on invalid transition', () => {
    expect(() => transitionState('WAITING_FOR_PROBLEM', 'FINISH_SESSION')).toThrow(
      'Invalid session transition'
    );
  });

  it('applies transition and patch atomically', () => {
    const nextContext = applySessionTransition(
      { state: 'APPROVING_EXPERTS', experts: [{ name: 'Коуч', description: 'D', system_prompt: 'S' }] },
      'APPROVE_EXPERTS',
      { currentExpertIndex: -1 }
    );

    expect(nextContext.state).toBe('DISCUSSION');
    expect(nextContext.currentExpertIndex).toBe(-1);
    expect(nextContext.experts).toHaveLength(1);
  });

  it('supports reopen flow from completed session', () => {
    const nextState = transitionState('COMPLETED', 'REOPEN_SESSION');
    expect(nextState).toBe('DISCUSSION');
  });
});

describe('sessionContext serialization', () => {
  it('roundtrips valid context', () => {
    const raw = serializeSessionContext({
      state: 'DISCUSSION',
      experts: [{ name: 'Критик', description: 'D', system_prompt: 'S' }],
      problem: 'Test',
      currentExpertIndex: 1,
    });

    const parsed = parseSessionContext(raw);
    expect(parsed.state).toBe('DISCUSSION');
    expect(parsed.problem).toBe('Test');
    expect(parsed.currentExpertIndex).toBe(1);
    expect(parsed.experts).toHaveLength(1);
  });

  it('drops malformed experts when parsing legacy/broken context', () => {
    const parsed = parseSessionContext(
      JSON.stringify({
        state: 'DISCUSSION',
        experts: [{ name: 'Broken' }],
      })
    );

    expect(parsed.state).toBe('DISCUSSION');
    expect(parsed.experts).toEqual([]);
  });
});
