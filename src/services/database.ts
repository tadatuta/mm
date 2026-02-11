import fs from 'fs';
import path from 'path';

import Database from 'better-sqlite3';
import { logger } from '../utils/logger';

// Интерфейсы для типизации данных
export interface User {
  id: number;
  telegram_id: number;
  username?: string;
  first_name?: string;
  settings?: string; // JSON string
  created_at: string;
}

export interface Session {
  id: number;
  user_id: number;
  status: 'active' | 'completed' | 'archived';
  title?: string;
  context?: string; // JSON string (текущий этап, эксперты и т.д.)
  created_at: string;
}

export interface Message {
  id: number;
  session_id: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  author_name?: string; // Для экспертов (например, "Маркетолог")
  created_at: string;
}

export interface Fact {
  id: number;
  user_id: number;
  content: string;
  created_at: string;
}

export class DatabaseService {
  private db: Database.Database;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath || process.env.DB_PATH || 'data/mastermind.db';

    logger.info(`Initializing database at ${resolvedPath}`);

    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      logger.info(`Creating database directory: ${dir}`);
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(resolvedPath);
    this.init();
  }

  // Инициализация таблиц
  private init() {
    logger.info('Initializing database...');
    this.db.pragma('journal_mode = WAL');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER UNIQUE NOT NULL,
        username TEXT,
        first_name TEXT,
        settings TEXT DEFAULT '{}',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        status TEXT DEFAULT 'active',
        title TEXT,
        context TEXT DEFAULT '{}',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        author_name TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE TABLE IF NOT EXISTS facts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_status ON sessions(user_id, status);
      CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id);
      CREATE INDEX IF NOT EXISTS idx_facts_user_id ON facts(user_id);
    `);
  }

  // --- User Methods ---
  getUser(telegramId: number): User | undefined {
    logger.debug('getUser', { telegramId });
    const stmt = this.db.prepare('SELECT * FROM users WHERE telegram_id = ?');
    return stmt.get(telegramId) as User | undefined;
  }

  createUser(telegramId: number, username?: string, firstName?: string): User {
    logger.info('Creating new user', { telegramId, username });
    const stmt = this.db.prepare(
      'INSERT INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)'
    );
    stmt.run(telegramId, username, firstName);
    logger.info('User created', { telegramId });
    return this.getUser(telegramId)!;
  }

  // --- Session Methods ---
  createSession(userId: number, title?: string): Session {
    logger.info('Creating session', { userId, title });
    const stmt = this.db.prepare(
      'INSERT INTO sessions (user_id, title) VALUES (?, ?)'
    );
    const result = stmt.run(userId, title);
    const sessionId = result.lastInsertRowid as number;
    logger.info('Session created', { sessionId });
    return this.getSession(sessionId)!;
  }

  getSession(id: number): Session | undefined {
    logger.debug('getSession', { id });
    const stmt = this.db.prepare('SELECT * FROM sessions WHERE id = ?');
    return stmt.get(id) as Session | undefined;
  }

  getActiveSession(userId: number): Session | undefined {
    logger.debug('getActiveSession', { userId });
    const stmt = this.db.prepare(
      "SELECT * FROM sessions WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC, id DESC LIMIT 1"
    );
    return stmt.get(userId) as Session | undefined;
  }

  getUserSessions(userId: number, limit: number = 10): Session[] {
    logger.debug('getUserSessions', { userId, limit });
    const stmt = this.db.prepare(
      'SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
    );
    return stmt.all(userId, limit) as Session[];
  }

  updateSession(id: number, updates: Partial<Pick<Session, 'title' | 'status' | 'context'>>) {
    logger.info('Updating session', { id, updates });
    const fields = [];
    const values = [];

    if (updates.title !== undefined) {
      fields.push('title = ?');
      values.push(updates.title);
    }
    if (updates.status !== undefined) {
      fields.push('status = ?');
      values.push(updates.status);
    }
    if (updates.context !== undefined) {
      fields.push('context = ?');
      values.push(updates.context);
    }

    if (fields.length === 0) return;

    values.push(id);
    const stmt = this.db.prepare(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`);
    stmt.run(...values);
  }

  // --- Message Methods ---
  addMessage(sessionId: number, role: 'user' | 'assistant' | 'system', content: string, authorName?: string): Message {
    logger.debug('addMessage', { sessionId, role, authorName, contentLength: content.length });
    const stmt = this.db.prepare(
      'INSERT INTO messages (session_id, role, content, author_name) VALUES (?, ?, ?, ?)'
    );
    const result = stmt.run(sessionId, role, content, authorName);
    return {
      id: result.lastInsertRowid as number,
      session_id: sessionId,
      role,
      content,
      author_name: authorName,
      created_at: new Date().toISOString() // Approximate
    };
  }

  getSessionMessages(sessionId: number): Message[] {
    logger.debug('getSessionMessages', { sessionId });
    const stmt = this.db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC, id ASC');
    return stmt.all(sessionId) as Message[];
  }

  // --- Fact Methods ---
  addFact(userId: number, content: string): Fact {
    logger.info('Adding fact', { userId, content });
    const stmt = this.db.prepare('INSERT INTO facts (user_id, content) VALUES (?, ?)');
    const result = stmt.run(userId, content);
    return {
      id: result.lastInsertRowid as number,
      user_id: userId,
      content,
      created_at: new Date().toISOString()
    };
  }

  getFacts(userId: number): Fact[] {
    logger.debug('getFacts', { userId });
    const stmt = this.db.prepare('SELECT * FROM facts WHERE user_id = ? ORDER BY created_at ASC, id ASC');
    return stmt.all(userId) as Fact[];
  }

  deleteFact(id: number): boolean {
    logger.info('Deleting fact', { id });
    const stmt = this.db.prepare('DELETE FROM facts WHERE id = ?');
    const result = stmt.run(id);
    return result.changes > 0;
  }

  close() {
    logger.info('Closing database connection');
    this.db.close();
  }
}

// Экспортируем синглтон для простоты использования
export const db = new DatabaseService();
