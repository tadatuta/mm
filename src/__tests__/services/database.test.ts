import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseService } from '../../services/database';

describe('DatabaseService', () => {
    let db: DatabaseService;

    beforeEach(() => {
        db = new DatabaseService(':memory:');
    });

    afterEach(() => {
        db.close();
    });

    // --- User Methods ---

    describe('User CRUD', () => {
        it('creates a user and retrieves by telegram_id', () => {
            const user = db.createUser(12345, 'testuser', 'Test');

            expect(user.telegram_id).toBe(12345);
            expect(user.username).toBe('testuser');
            expect(user.first_name).toBe('Test');
            expect(user.id).toBeGreaterThan(0);
        });

        it('returns undefined for non-existing user', () => {
            const user = db.getUser(99999);
            expect(user).toBeUndefined();
        });

        it('retrieves an existing user by getUser', () => {
            db.createUser(12345, 'testuser', 'Test');
            const user = db.getUser(12345);

            expect(user).toBeDefined();
            expect(user!.telegram_id).toBe(12345);
        });

        it('creates a user without optional fields', () => {
            const user = db.createUser(12345);

            expect(user.telegram_id).toBe(12345);
            expect(user.username).toBeNull();
            expect(user.first_name).toBeNull();
        });
    });

    // --- Session Methods ---

    describe('Session CRUD', () => {
        let userId: number;

        beforeEach(() => {
            const user = db.createUser(12345, 'testuser');
            userId = user.id;
        });

        it('creates a session', () => {
            const session = db.createSession(userId, 'Test Session');

            expect(session.user_id).toBe(userId);
            expect(session.title).toBe('Test Session');
            expect(session.status).toBe('active');
        });

        it('gets a session by id', () => {
            const created = db.createSession(userId, 'Test');
            const session = db.getSession(created.id);

            expect(session).toBeDefined();
            expect(session!.id).toBe(created.id);
        });

        it('returns undefined for non-existing session', () => {
            expect(db.getSession(9999)).toBeUndefined();
        });

        it('gets the active session for a user', () => {
            db.createSession(userId, 'Session 1');
            db.createSession(userId, 'Session 2');

            const active = db.getActiveSession(userId);
            expect(active).toBeDefined();
            expect(active!.status).toBe('active');
            expect(active!.user_id).toBe(userId);
        });

        it('returns undefined when no active session', () => {
            const session = db.createSession(userId, 'Test');
            db.updateSession(session.id, { status: 'completed' });

            expect(db.getActiveSession(userId)).toBeUndefined();
        });

        it('lists user sessions', () => {
            db.createSession(userId, 'First');
            db.createSession(userId, 'Second');
            db.createSession(userId, 'Third');

            const sessions = db.getUserSessions(userId, 10);
            expect(sessions).toHaveLength(3);
            // All sessions are returned
            const titles = sessions.map(s => s.title);
            expect(titles).toContain('First');
            expect(titles).toContain('Second');
            expect(titles).toContain('Third');
        });

        it('respects limit in getUserSessions', () => {
            for (let i = 0; i < 5; i++) {
                db.createSession(userId, `Session ${i}`);
            }

            const sessions = db.getUserSessions(userId, 2);
            expect(sessions).toHaveLength(2);
        });

        it('updates session title', () => {
            const session = db.createSession(userId, 'Old Title');
            db.updateSession(session.id, { title: 'New Title' });

            const updated = db.getSession(session.id);
            expect(updated!.title).toBe('New Title');
        });

        it('updates session status', () => {
            const session = db.createSession(userId);
            db.updateSession(session.id, { status: 'completed' });

            const updated = db.getSession(session.id);
            expect(updated!.status).toBe('completed');
        });

        it('updates session context', () => {
            const session = db.createSession(userId);
            const ctx = JSON.stringify({ state: 'DISCUSSION', experts: [] });
            db.updateSession(session.id, { context: ctx });

            const updated = db.getSession(session.id);
            expect(updated!.context).toBe(ctx);
        });

        it('updates multiple fields at once', () => {
            const session = db.createSession(userId, 'Old');
            db.updateSession(session.id, { title: 'New', status: 'completed' });

            const updated = db.getSession(session.id);
            expect(updated!.title).toBe('New');
            expect(updated!.status).toBe('completed');
        });

        it('ignores update with no fields', () => {
            const session = db.createSession(userId, 'Test');
            db.updateSession(session.id, {});

            const updated = db.getSession(session.id);
            expect(updated!.title).toBe('Test');
        });
    });

    // --- Message Methods ---

    describe('Message CRUD', () => {
        let sessionId: number;

        beforeEach(() => {
            const user = db.createUser(12345);
            const session = db.createSession(user.id, 'Test Session');
            sessionId = session.id;
        });

        it('adds and retrieves messages', () => {
            db.addMessage(sessionId, 'user', 'Hello!');
            db.addMessage(sessionId, 'assistant', 'Hi there!', 'Expert1');

            const messages = db.getSessionMessages(sessionId);
            expect(messages).toHaveLength(2);
        });

        it('preserves message ordering (ASC by created_at)', () => {
            db.addMessage(sessionId, 'user', 'First');
            db.addMessage(sessionId, 'assistant', 'Second');
            db.addMessage(sessionId, 'user', 'Third');

            const messages = db.getSessionMessages(sessionId);
            expect(messages[0].content).toBe('First');
            expect(messages[1].content).toBe('Second');
            expect(messages[2].content).toBe('Third');
        });

        it('stores author_name for expert messages', () => {
            db.addMessage(sessionId, 'assistant', 'Expert says', 'Коуч');

            const messages = db.getSessionMessages(sessionId);
            expect(messages[0].author_name).toBe('Коуч');
        });

        it('returns empty array when no messages', () => {
            const messages = db.getSessionMessages(sessionId);
            expect(messages).toEqual([]);
        });

        it('addMessage returns the created message', () => {
            const msg = db.addMessage(sessionId, 'user', 'Test content');

            expect(msg.id).toBeGreaterThan(0);
            expect(msg.session_id).toBe(sessionId);
            expect(msg.role).toBe('user');
            expect(msg.content).toBe('Test content');
        });
    });

    // --- Fact Methods ---

    describe('Fact CRUD', () => {
        let userId: number;

        beforeEach(() => {
            const user = db.createUser(12345);
            userId = user.id;
        });

        it('adds and retrieves facts', () => {
            db.addFact(userId, 'Пользователя зовут Алексей');
            db.addFact(userId, 'Работает дизайнером');

            const facts = db.getFacts(userId);
            expect(facts).toHaveLength(2);
            expect(facts[0].content).toBe('Пользователя зовут Алексей');
            expect(facts[1].content).toBe('Работает дизайнером');
        });

        it('deletes a fact', () => {
            const fact = db.addFact(userId, 'Some fact');
            const deleted = db.deleteFact(fact.id);

            expect(deleted).toBe(true);
            expect(db.getFacts(userId)).toHaveLength(0);
        });

        it('returns false when deleting non-existing fact', () => {
            const deleted = db.deleteFact(9999);
            expect(deleted).toBe(false);
        });

        it('returns empty array when no facts', () => {
            expect(db.getFacts(userId)).toEqual([]);
        });

        it('addFact returns the created fact', () => {
            const fact = db.addFact(userId, 'Test fact');

            expect(fact.id).toBeGreaterThan(0);
            expect(fact.user_id).toBe(userId);
            expect(fact.content).toBe('Test fact');
        });

        it('facts are user-scoped', () => {
            const user2 = db.createUser(67890);
            db.addFact(userId, 'Fact for user 1');
            db.addFact(user2.id, 'Fact for user 2');

            expect(db.getFacts(userId)).toHaveLength(1);
            expect(db.getFacts(user2.id)).toHaveLength(1);
        });
    });
});
