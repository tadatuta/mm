import { describe, it, expect } from 'vitest';
import { DEFAULT_SESSION_CONTEXT, getSessionContext } from '../../domain/sessionContext';
import type { Session } from '../../services/database';

function makeSession(context?: string): Session {
    return {
        id: 1,
        user_id: 1,
        status: 'active',
        context,
        created_at: new Date().toISOString(),
    };
}

describe('getSessionContext', () => {
    it('parses valid context JSON', () => {
        const ctx = {
            state: 'DISCUSSION' as const,
            experts: [{ name: 'Test', description: 'Desc', system_prompt: 'Prompt' }],
            problem: 'Test problem',
            currentExpertIndex: 1,
        };
        const session = makeSession(JSON.stringify(ctx));
        const result = getSessionContext(session);

        expect(result.state).toBe('DISCUSSION');
        expect(result.experts).toHaveLength(1);
        expect(result.problem).toBe('Test problem');
        expect(result.currentExpertIndex).toBe(1);
    });

    it('returns defaults for empty context', () => {
        const session = makeSession('');
        const result = getSessionContext(session);

        expect(result.state).toBe('WAITING_FOR_PROBLEM');
        expect(result.experts).toEqual([]);
    });

    it('returns defaults for undefined context', () => {
        const session = makeSession(undefined);
        const result = getSessionContext(session);

        expect(result.state).toBe('WAITING_FOR_PROBLEM');
        expect(result.experts).toEqual([]);
    });

    it('returns defaults for invalid JSON', () => {
        const session = makeSession('not valid json {{{');
        const result = getSessionContext(session);

        expect(result.state).toBe('WAITING_FOR_PROBLEM');
        expect(result.experts).toEqual([]);
    });

    it('merges partial context with defaults', () => {
        const session = makeSession('{"state": "APPROVING_EXPERTS"}');
        const result = getSessionContext(session);

        expect(result.state).toBe('APPROVING_EXPERTS');
        expect(result.experts).toEqual([]); // From defaults
    });

    it('does not mutate DEFAULT_SESSION_CONTEXT', () => {
        const session = makeSession('{"state": "DISCUSSION", "experts": [{"name": "X"}]}');
        getSessionContext(session);

        expect(DEFAULT_SESSION_CONTEXT.state).toBe('WAITING_FOR_PROBLEM');
        expect(DEFAULT_SESSION_CONTEXT.experts).toEqual([]);
    });
});
