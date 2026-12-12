import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import type { SQLiteDBConnection, capSQLiteSet } from '@capacitor-community/sqlite';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';

import { DB_NAME, DB_VERSION, MIGRATIONS } from '../database/migrations';

/** A value that can be bound to a `?` placeholder. */
export type SqlValue = string | number | null;

export interface RunResult {
  /** Rows inserted, updated or deleted. */
  changes: number;
  /** Row id of the last inserted row, when there was one. */
  lastId?: number;
}

/**
 * The single entry point to the app's SQLite database: opens it, applies the
 * schema migrations and runs statements. Feature services (settings, comics…)
 * build their queries on top of this one and never touch the plugin directly.
 *
 * On the web (`ionic serve`) the database lives in IndexedDB through the
 * `jeep-sqlite` element, and is saved there after every write.
 */
@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private readonly isWeb = Capacitor.getPlatform() === 'web';
  private db?: SQLiteDBConnection;
  private initializing?: Promise<void>;
  /** Statements being run, which lock() lets finish. */
  private readonly running = new Set<Promise<unknown>>();
  /** While the app is locked: resolves when it is unlocked. Everything waits for it. */
  private gate?: Promise<void>;
  private openGate?: () => void;
  private locking?: Promise<void>;

  /** Opens the database and brings its schema up to date. Safe to call more than once. */
  init(): Promise<void> {
    return this.use(async () => undefined);
  }

  /**
   * Closes the database, so it stays encrypted, and makes every query wait until
   * unlock(). Statements already running finish first.
   */
  lock(): Promise<void> {
    this.gate ??= new Promise((resolve) => (this.openGate = resolve));
    this.locking = Promise.allSettled(this.running).then(() => this.close());
    return this.locking;
  }

  /** Lets queries through again. The first one opens the database. */
  async unlock(): Promise<void> {
    await this.locking?.catch(() => undefined);
    this.gate = undefined;
    this.openGate?.();
  }

  private connect(): Promise<void> {
    this.initializing ??= this.open().catch((error: unknown) => {
      // Lets a later call try again.
      this.initializing = undefined;
      throw error;
    });
    return this.initializing;
  }

  /** Runs a SELECT and returns its rows. */
  async query<T>(statement: string, values: SqlValue[] = []): Promise<T[]> {
    const result = await this.use((db) => db.query(statement, values));
    return (result.values ?? []) as T[];
  }

  /** Runs a SELECT and returns its first row, or null. */
  async queryOne<T>(statement: string, values: SqlValue[] = []): Promise<T | null> {
    const rows = await this.query<T>(statement, values);
    return rows[0] ?? null;
  }

  /** Runs one INSERT, UPDATE or DELETE in its own transaction. */
  async run(statement: string, values: SqlValue[] = []): Promise<RunResult> {
    return this.use(async (db) => {
      const result = await db.run(statement, values, true);
      await this.persist();
      return this.toRunResult(result.changes);
    });
  }

  /** Runs several statements in one transaction: all of them apply, or none. */
  async runAll(statements: { statement: string; values?: SqlValue[] }[]): Promise<RunResult> {
    const set: capSQLiteSet[] = statements.map(({ statement, values }) => ({ statement, values: values ?? [] }));
    return this.use(async (db) => {
      const result = await db.executeSet(set, true);
      await this.persist();
      return this.toRunResult(result.changes);
    });
  }

  /** Closes the connection. The next query opens it again. */
  async close(): Promise<void> {
    if (!this.db) {
      return;
    }
    await this.sqlite.closeConnection(DB_NAME, false);
    this.db = undefined;
    this.initializing = undefined;
  }

  /** Runs `work` with the open database, once the app is unlocked. */
  private async use<T>(work: (db: SQLiteDBConnection) => Promise<T>): Promise<T> {
    while (this.gate) {
      await this.gate;
    }
    const run = this.connection().then(work);
    this.running.add(run);
    try {
      return await run;
    } finally {
      this.running.delete(run);
    }
  }

  private async connection(): Promise<SQLiteDBConnection> {
    await this.connect();
    if (!this.db) {
      throw new Error('The database is not open');
    }
    return this.db;
  }

  private async open(): Promise<void> {
    if (this.isWeb) {
      await this.initWebStore();
    }

    await this.sqlite.addUpgradeStatement(DB_NAME, MIGRATIONS);

    // After a web view reload the native side may still hold the connection.
    const consistent = (await this.sqlite.checkConnectionsConsistency()).result;
    const exists = (await this.sqlite.isConnection(DB_NAME, false)).result;
    const db =
      consistent && exists ? await this.sqlite.retrieveConnection(DB_NAME, false) : await this.createConnection();

    await db.open();
    // Needed for ON DELETE CASCADE; it can't be set inside a transaction.
    await db.execute('PRAGMA foreign_keys = ON;', false);
    this.db = db;
    await this.persist();
  }

  /**
   * Opens the database encrypted with SQLCipher on iOS and Android, when
   * encryption is enabled in capacitor.config.ts. The web has no encryption.
   *
   * The passphrase is random, made on first launch and kept by the plugin in
   * the iOS Keychain / Android Keystore-backed preferences; the app never stores it.
   */
  private async createConnection(): Promise<SQLiteDBConnection> {
    const encrypted = !this.isWeb && !!(await this.sqlite.isInConfigEncryption()).result;
    if (!encrypted) {
      return this.sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
    }

    if (!(await this.sqlite.isSecretStored()).result) {
      await this.sqlite.setEncryptionSecret(generatePassphrase());
    }
    // 'encryption' encrypts a database created before encryption was enabled;
    // 'secret' opens (or creates) an encrypted one with the stored passphrase.
    const exists = !!(await this.sqlite.isDatabase(DB_NAME)).result;
    const plain = exists && !(await this.sqlite.isDatabaseEncrypted(DB_NAME)).result;
    return this.sqlite.createConnection(DB_NAME, true, plain ? 'encryption' : 'secret', DB_VERSION, false);
  }

  /** Registers and adds the `<jeep-sqlite>` element the web implementation needs. */
  private async initWebStore(): Promise<void> {
    const { defineCustomElements } = await import('jeep-sqlite/loader');
    await defineCustomElements(window);
    if (!document.querySelector('jeep-sqlite')) {
      // Loads sql-wasm.wasm from /assets (copied there by angular.json).
      document.body.appendChild(document.createElement('jeep-sqlite'));
    }
    await customElements.whenDefined('jeep-sqlite');
    await this.sqlite.initWebStore();
  }

  /** On the web, writes the in-memory database to IndexedDB. Native databases are files already. */
  private async persist(): Promise<void> {
    if (this.isWeb) {
      await this.sqlite.saveToStore(DB_NAME);
    }
  }

  private toRunResult(changes: { changes?: number; lastId?: number } | undefined): RunResult {
    return { changes: changes?.changes ?? 0, lastId: changes?.lastId };
  }
}

/** A random 256-bit passphrase, hex-encoded. */
function generatePassphrase(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
