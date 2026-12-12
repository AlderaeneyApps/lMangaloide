import { TestBed } from '@angular/core/testing';

import { DatabaseService } from './database.service';

/** The parts of the service that reach the plugin. */
interface Internals {
  open(): Promise<void>;
  close(): Promise<void>;
  db?: unknown;
  initializing?: Promise<void>;
}

describe('DatabaseService lock', () => {
  let service: DatabaseService;
  const connection = { query: vi.fn(async () => ({ values: [{ id: 1 }] })) };
  let opened: number;
  let closed: number;

  beforeEach(() => {
    connection.query.mockClear();
    opened = closed = 0;
    service = TestBed.inject(DatabaseService);
    const internals = service as unknown as Internals;
    internals.open = async () => {
      opened++;
      internals.db = connection;
    };
    internals.close = async () => {
      closed++;
      internals.db = internals.initializing = undefined;
    };
  });

  it('makes queries wait, without opening the database, until it is unlocked', async () => {
    void service.lock();
    const rows = service.query('SELECT 1;');
    await new Promise((resolve) => setTimeout(resolve));
    expect(opened).toBe(0);

    await service.unlock();
    expect(await rows).toEqual([{ id: 1 }]);
    expect(opened).toBe(1);
  });

  it('lets a running query finish before closing, and opens again afterwards', async () => {
    let finish!: () => void;
    connection.query.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ values: [{ id: 2 }] }))),
    );
    const rows = service.query('SELECT 2;');
    await new Promise((resolve) => setTimeout(resolve));
    const locking = service.lock();
    await new Promise((resolve) => setTimeout(resolve));
    expect(closed).toBe(0);

    finish();
    await locking;
    expect(await rows).toEqual([{ id: 2 }]);
    expect(closed).toBe(1);

    await service.unlock();
    await service.query('SELECT 1;');
    expect(opened).toBe(2);
  });
});
