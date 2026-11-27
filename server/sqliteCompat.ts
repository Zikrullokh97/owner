import { DatabaseSync, type StatementSync } from 'node:sqlite';

export interface CompatStatement {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
}

export class CompatDatabase {
  public raw: DatabaseSync;

  constructor(filename: string) {
    this.raw = new DatabaseSync(filename);
  }

  pragma(str: string) {
    this.raw.exec(`PRAGMA ${str};`);
  }

  exec(sql: string) {
    this.raw.exec(sql);
  }

  prepare(sql: string): CompatStatement {
    const stmt: StatementSync = this.raw.prepare(sql);
    return {
      get: (...params: unknown[]) => stmt.get(...(params as never[])),
      all: (...params: unknown[]) => stmt.all(...(params as never[])),
      run: (...params: unknown[]) => {
        const res = stmt.run(...(params as never[]));
        return {
          changes: Number(res.changes),
          lastInsertRowid: res.lastInsertRowid
        };
      }
    };
  }

  transaction<T>(fn: () => T): () => T {
    return () => {
      this.raw.exec('BEGIN');
      try {
        const result = fn();
        this.raw.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          this.raw.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    };
  }

  close() {
    this.raw.close();
  }
}
