import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function toSqlParams(params: unknown[] | unknown): SQLInputValue[] {
  if (Array.isArray(params)) {
    return params as SQLInputValue[];
  }
  if (params === undefined) return [];
  return [params as SQLInputValue];
}

export class MockSQLiteDatabase {
  private readonly raw: DatabaseSync;

  constructor(name = ':memory:') {
    this.raw = new DatabaseSync(name === 'ratil.db' ? ':memory:' : name);
  }

  async execAsync(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async runAsync(sql: string, params: unknown[] = []): Promise<{ changes: number; lastInsertRowId: number }> {
    const stmt = this.raw.prepare(sql);
    const res = stmt.run(...toSqlParams(params));
    return {
      changes: Number(res.changes),
      lastInsertRowId: Number(res.lastInsertRowid),
    };
  }

  async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    const stmt = this.raw.prepare(sql);
    const row = stmt.get(...toSqlParams(params));
    return (row as T | undefined) ?? null;
  }

  async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.raw.prepare(sql);
    return stmt.all(...toSqlParams(params)) as T[];
  }

  async withExclusiveTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.raw.exec('BEGIN');
    try {
      await task();
      this.raw.exec('COMMIT');
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    return this.withExclusiveTransactionAsync(task);
  }

  async closeAsync(): Promise<void> {
    this.raw.close();
  }
}

export async function openDatabaseAsync(name: string): Promise<MockSQLiteDatabase> {
  return new MockSQLiteDatabase(name);
}
