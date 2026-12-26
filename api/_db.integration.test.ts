import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { AppState } from '../src/domain/types';

// Волна A, итерация 2: интеграционный стенд для api/_db.ts на настоящем
// Postgres в WASM (PGlite, in-memory). DATABASE_URL в окружении нет и
// локального Postgres нет — neon() подменён фейковым sql-тегом поверх
// одного экземпляра PGlite.
//
// Поверхность драйвера, которую реально используют вызываемые функции
// (инвентаризация по api/_db.ts):
//   - sql`…` → Promise<rows>            (все функции)
//   - sql.query(text, params)           (только addWorkspaceColumn)
//   - sql.transaction(cb)               (addEmployee, importWorkspaceState,
//                                        restoreDeletedEmployee, …)
//     cb получает tx-тег и возвращает МАССИВ отложенных запросов;
//     построение массива может бросить (ReferenceError на employeesJson
//     в restoreDeletedEmployee) — ошибка обязана проброситься, а не
//     глотаться. Транзакция: BEGIN → по очереди → COMMIT, при ошибке
//     ROLLBACK и rethrow.
// Параметры — позиционные $1..$n по порядку интерполяций.

process.env.DATABASE_URL = 'postgres://pglite-stand.invalid/db';

type Row = Record<string, unknown>;
type RunQuery = (text: string, params: unknown[]) => Promise<Row[]>;

class DeferredQuery implements PromiseLike<Row[]> {
  private promise: Promise<Row[]> | null = null;

  constructor(
    private readonly text: string,
    private readonly params: unknown[],
    private readonly run: RunQuery,
  ) {}

  private exec(): Promise<Row[]> {
    this.promise ??= this.run(this.text, this.params);
    return this.promise;
  }

  then<TResult1 = Row[], TResult2 = never>(
    onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<Row[] | TResult> {
    return this.exec().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<Row[]> {
    return this.exec().finally(onfinally);
  }
}

type FakeSql = {
  (strings: TemplateStringsArray, ...values: unknown[]): DeferredQuery;
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
  transaction: (cb: (tx: FakeSql) => unknown[]) => Promise<unknown[]>;
};

const holder = vi.hoisted(() => ({ sql: null as unknown }));

vi.mock('@neondatabase/serverless', () => ({
  neon: () => holder.sql,
}));

let pg: PGlite;
let db: typeof import('./_db');

function buildFakeSql(run: RunQuery): FakeSql {
  const tag = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = '';
    strings.forEach((part, index) => {
      text += part;
      if (index < values.length) {
        text += `$${index + 1}`;
      }
    });
    return new DeferredQuery(text, values, run);
  }) as FakeSql;

  tag.query = (text: string, params: unknown[] = []) => run(text, params);

  tag.transaction = async (cb: (tx: FakeSql) => unknown[]) => {
    // Построение массива запросов может бросить (напр. ReferenceError) —
    // пробрасываем как есть, транзакция ещё не начата.
    const queries = cb(tag);
    await run('begin', []);
    try {
      const results: unknown[] = [];
      for (const query of queries) {
        results.push(await (query as DeferredQuery));
      }
      await run('commit', []);
      return results;
    } catch (error) {
      await run('rollback', []).catch(() => undefined);
      throw error;
    }
  };

  return tag;
}

async function seedWorkspace(workspaceId: string) {
  await pg.query('insert into workspaces (id, name) values ($1, $2)', [workspaceId, 'PVZ workspace']);
}

function makeEmployee(partial: Partial<AppState['employees'][number]> & { id: string }): AppState['employees'][number] {
  return {
    name: partial.id,
    dailyRate: 2500,
    weekdayRate: 2500,
    weekendRate: 2500,
    rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
    color: '#7c3aed',
    active: true,
    createdAt: '2026-05-01T00:00:00.000Z',
    ...partial,
  };
}

function makeState(employees: AppState['employees']): AppState {
  return {
    location: { id: 'main', name: 'Основной пункт' },
    employees,
    shifts: [],
    payments: [],
    dayNotes: [],
  };
}

const day = (value: unknown) => String(value).slice(0, 10);

beforeAll(async () => {
  pg = new PGlite();
  // Все запросы — строго по очереди через одну цепочку: у PGlite одно
  // соединение, а getState стреляет шестью запросами через Promise.all.
  let chain: Promise<unknown> = Promise.resolve();
  const run: RunQuery = (text, params) => {
    const task = chain.then(async () => {
      const result = await pg.query(text, params as never[]);
      return result.rows as Row[];
    });
    chain = task.catch(() => undefined);
    return task;
  };
  holder.sql = buildFakeSql(run);

  db = await import('./_db');
  await db.ensureSchema();
}, 120_000);

describe('api/_db на PGlite (волна A, итерация 2)', () => {
  it('12: importWorkspaceState — два сотрудника, у каждого одна запись истории ставок', async () => {
    const workspaceId = 'ws-import-12';
    await seedWorkspace(workspaceId);

    const state = makeState([
      makeEmployee({
        id: 'emp-a',
        name: 'Анна',
        dailyRate: 2000,
        weekdayRate: 2000,
        weekendRate: 2200,
        color: '#7c3aed',
        rateHistory: [{ effectiveFrom: '2024-01-01', weekdayRate: 2000, weekendRate: 2200 }],
      }),
      makeEmployee({
        id: 'emp-b',
        name: 'Борис',
        dailyRate: 3000,
        weekdayRate: 3000,
        weekendRate: 3100,
        color: '#0e7490',
        rateHistory: [{ effectiveFrom: '2024-02-01', weekdayRate: 3000, weekendRate: 3100 }],
      }),
    ]);

    await db.importWorkspaceState(workspaceId, state);

    const loaded = await db.getState(workspaceId);
    expect(loaded.employees).toHaveLength(2);

    const anna = loaded.employees.find((employee) => employee.id === 'emp-a');
    const boris = loaded.employees.find((employee) => employee.id === 'emp-b');
    expect(anna?.rateHistory).toHaveLength(1);
    expect(day(anna?.rateHistory?.[0]?.effectiveFrom)).toBe('2024-01-01');
    expect(anna?.rateHistory?.[0]).toMatchObject({ weekdayRate: 2000, weekendRate: 2200 });
    expect(boris?.rateHistory).toHaveLength(1);
    expect(day(boris?.rateHistory?.[0]?.effectiveFrom)).toBe('2024-02-01');
    expect(boris?.rateHistory?.[0]).toMatchObject({ weekdayRate: 3000, weekendRate: 3100 });
  }, 60_000);

  it('12b: importWorkspaceState — два сотрудника с пустой историей получают backfill 1970-01-01', async () => {
    const workspaceId = 'ws-import-12b';
    await seedWorkspace(workspaceId);

    const state = makeState([
      makeEmployee({
        id: 'emp-c',
        name: 'Вера',
        dailyRate: 2100,
        weekdayRate: 2100,
        weekendRate: 2300,
        color: '#7c3aed',
        rateHistory: [],
      }),
      makeEmployee({
        id: 'emp-d',
        name: 'Гриша',
        dailyRate: 3200,
        weekdayRate: 3200,
        weekendRate: 3400,
        color: '#0e7490',
        rateHistory: [],
      }),
    ]);

    await db.importWorkspaceState(workspaceId, state);

    const loaded = await db.getState(workspaceId);
    expect(loaded.employees).toHaveLength(2);
    for (const [id, weekdayRate, weekendRate] of [
      ['emp-c', 2100, 2300],
      ['emp-d', 3200, 3400],
    ] as const) {
      const employee = loaded.employees.find((candidate) => candidate.id === id);
      expect(employee?.rateHistory).toHaveLength(1);
      expect(day(employee?.rateHistory?.[0]?.effectiveFrom)).toBe('1970-01-01');
      expect(employee?.rateHistory?.[0]).toMatchObject({ weekdayRate, weekendRate });
    }
  }, 60_000);

  it('13: deleteArchivedEmployee → restoreDeletedEmployee возвращает сотрудника, обе ставки, смену и платёж', async () => {
    const workspaceId = 'ws-restore-13';
    const employeeId = 'emp-archived-13';
    const undoToken = 'undo-token-13';
    await seedWorkspace(workspaceId);

    // Сид — прямым SQL (импорт до фикса сломан; сид не часть проверяемого пути).
    await pg.query(
      `insert into employees (id, workspace_id, name, daily_rate, weekday_rate, weekend_rate, color, active, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [employeeId, workspaceId, 'Архивный', 3000, 3000, 3200, '#7c3aed', false, '2026-01-01T00:00:00.000Z'],
    );
    await pg.query(
      `insert into employee_rate_history (id, workspace_id, employee_id, effective_from, weekday_rate, weekend_rate)
       values ($1, $2, $3, $4, $5, $6), ($7, $2, $3, $8, $9, $10)`,
      [
        'rate-13-1', workspaceId, employeeId, '1970-01-01', 2000, 2200,
        'rate-13-2', '2026-05-01', 3000, 3200,
      ],
    );
    await pg.query(
      `insert into shifts (id, workspace_id, employee_id, work_date) values ($1, $2, $3, $4)`,
      ['shift-13-1', workspaceId, employeeId, '2026-05-04'],
    );
    await pg.query(
      `insert into salary_payments (id, workspace_id, employee_id, amount, paid_at, kind, note)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      ['pay-13-1', workspaceId, employeeId, 1500, '2026-05-10', 'payment', 'тестовая выплата'],
    );

    // Undo живёт 40 секунд — delete и restore подряд, в одном тесте.
    await db.deleteArchivedEmployee(workspaceId, employeeId, undoToken);
    const afterDelete = await db.getState(workspaceId);
    expect(afterDelete.employees.find((employee) => employee.id === employeeId)).toBeUndefined();

    await db.restoreDeletedEmployee(workspaceId, undoToken);

    const restored = await db.getState(workspaceId);
    const employee = restored.employees.find((candidate) => candidate.id === employeeId);
    expect(employee).toBeDefined();
    expect(employee?.active).toBe(false);
    expect(employee?.rateHistory).toHaveLength(2);
    expect(day(employee?.rateHistory?.[0]?.effectiveFrom)).toBe('1970-01-01');
    expect(employee?.rateHistory?.[0]).toMatchObject({ weekdayRate: 2000, weekendRate: 2200 });
    expect(day(employee?.rateHistory?.[1]?.effectiveFrom)).toBe('2026-05-01');
    expect(employee?.rateHistory?.[1]).toMatchObject({ weekdayRate: 3000, weekendRate: 3200 });

    const shift = restored.shifts.find((candidate) => candidate.id === 'shift-13-1');
    expect(shift?.employeeId).toBe(employeeId);
    expect(day(shift?.date)).toBe('2026-05-04');

    const payment = restored.payments.find((candidate) => candidate.id === 'pay-13-1');
    expect(payment?.employeeId).toBe(employeeId);
    expect(payment?.amount).toBe(1500);
    expect(day(payment?.paidAt)).toBe('2026-05-10');
  }, 60_000);
});

describe('api/_db на PGlite (волна B: openings)', () => {
  it('B1: setOpeningBalance — upsert по сотруднику, clearOpeningBalance удаляет', async () => {
    const workspaceId = 'ws-opening-b1';
    await seedWorkspace(workspaceId);
    await db.importWorkspaceState(workspaceId, makeState([makeEmployee({ id: 'emp-open' })]));

    await db.setOpeningBalance(workspaceId, 'emp-open', '2026-11-23', 0, 'полный расчёт 22.11');
    let loaded = await db.getState(workspaceId);
    expect(loaded.openings).toHaveLength(1);
    expect(loaded.openings?.[0]).toMatchObject({
      employeeId: 'emp-open',
      amount: 0,
      comment: 'полный расчёт 22.11',
    });
    expect(day(loaded.openings?.[0]?.asOf)).toBe('2026-11-23');

    // Вторая запись того же сотрудника — не дубль, а замена (upsert).
    await db.setOpeningBalance(workspaceId, 'emp-open', '2026-11-24', -1500, 'аванс');
    loaded = await db.getState(workspaceId);
    expect(loaded.openings).toHaveLength(1);
    expect(loaded.openings?.[0]).toMatchObject({ amount: -1500, comment: 'аванс' });
    expect(day(loaded.openings?.[0]?.asOf)).toBe('2026-11-24');

    await db.clearOpeningBalance(workspaceId, 'emp-open');
    loaded = await db.getState(workspaceId);
    expect(loaded.openings).toEqual([]);
  }, 60_000);

  it('B2: importWorkspaceState переносит openings туда-обратно', async () => {
    const workspaceId = 'ws-opening-b2';
    await seedWorkspace(workspaceId);

    const state: AppState = {
      ...makeState([makeEmployee({ id: 'emp-imp' })]),
      openings: [
        {
          employeeId: 'emp-imp',
          asOf: '2026-09-10',
          amount: 7000,
          comment: 'перенос из тетради',
          createdAt: '2026-09-10T00:00:00.000Z',
        },
      ],
    };
    await db.importWorkspaceState(workspaceId, state);

    const loaded = await db.getState(workspaceId);
    expect(loaded.openings).toHaveLength(1);
    expect(loaded.openings?.[0]).toMatchObject({
      employeeId: 'emp-imp',
      amount: 7000,
      comment: 'перенос из тетради',
    });
    expect(day(loaded.openings?.[0]?.asOf)).toBe('2026-09-10');
  }, 60_000);

  it('B3: deleteArchivedEmployee уносит opening, restoreDeletedEmployee возвращает', async () => {
    const workspaceId = 'ws-opening-b3';
    const employeeId = 'emp-del-open';
    const undoToken = 'undo-token-b3';
    await seedWorkspace(workspaceId);
    await db.importWorkspaceState(
      workspaceId,
      makeState([makeEmployee({ id: employeeId, active: false })]),
    );
    await db.setOpeningBalance(workspaceId, employeeId, '2026-11-23', 5000, 'долг за август');

    // Undo живёт 40 секунд — delete и restore подряд, в одном тесте.
    await db.deleteArchivedEmployee(workspaceId, employeeId, undoToken);
    const afterDelete = await db.getState(workspaceId);
    expect(afterDelete.employees.find((employee) => employee.id === employeeId)).toBeUndefined();
    expect(afterDelete.openings).toEqual([]);

    await db.restoreDeletedEmployee(workspaceId, undoToken);
    const restored = await db.getState(workspaceId);
    expect(restored.employees.find((employee) => employee.id === employeeId)).toBeDefined();
    expect(restored.openings).toHaveLength(1);
    expect(restored.openings?.[0]).toMatchObject({ employeeId, amount: 5000, comment: 'долг за август' });
    expect(day(restored.openings?.[0]?.asOf)).toBe('2026-11-23');
  }, 60_000);
});

it('offline queue commits once per workspace, preserves concurrent changes and never resurrects deleted payments', async () => {
  const { synchronize } = await import('./_sync');
  const { operation, preview } = await import('../src/domain/offline');
  const w = 'queued';
  await seedWorkspace(w);
  let state = await db.getState(w);
  async function sync(change: import('../src/domain/offline').LocalAction) {
    const op = operation(state, change, crypto.randomUUID());
    await synchronize(w, op);
    await synchronize(w, op);
    state = preview(state, op);
    return op;
  }
  const { id: employeeId } = await sync({ action:'addEmployee', name:'Лена', weekdayRate:2000, weekendRate:2400 });
  const date = '2026-06-18';
  await sync({ action:'toggleShift', employeeId, date });
  await sync({ action:'saveDayNote', date, comment:'проверка' });
  const pay = await sync({ action:'addPayment', employeeId, amount:500, paidAt:date });
  const stale = operation(state, { action:'updatePayment', employeeId, id:pay.id, amount:50, paidAt:date }, crypto.randomUUID());
  await sync({ action:'updatePayment', employeeId, id:pay.id, amount:750, paidAt:date });
  await expect(synchronize(w,stale)).rejects.toThrow();
  await sync({ action:'updateEmployeeColor', employeeId, color:'#2563eb' });
  await sync({ action:'updateEmployeeRates', employeeId, effectiveFrom:date, weekdayRate:2300, weekendRate:2600 });
  await sync({ action:'updateEmployeeRates', employeeId, effectiveFrom:date, weekdayRate:2500, weekendRate:2800 });
  await sync({ action:'setOpeningBalance', employeeId, asOf:date, amount:150 });
  await sync({ action:'setOpeningBalance', employeeId, asOf:date, amount:250 });
  await sync({ action:'clearOpeningBalance', employeeId });
  await sync({ action:'updateLocation', name:'Тест' });
  const result = await db.getState(w);
  expect(result.payments).toEqual(state.payments);
  expect(result.shifts).toEqual(state.shifts);
  expect(result.employees[0].rateHistory).toEqual(state.employees[0].rateHistory);
  await db.deletePayment(w,pay.id,employeeId,'offline-delete-123');
  await synchronize(w,pay);
  await sync({ action:'saveDayNote',date,comment:'обновлено' });
  await sync({ action:'saveDayNote',date,comment:'' });
  await sync({ action:'toggleShift',employeeId,date });
  await sync({ action:'archiveEmployee',employeeId });
  await sync({ action:'restoreArchivedEmployee',employeeId });
  expect(await db.getState(w)).toMatchObject({payments:[],shifts:[],openings:[],dayNotes:[]});
}, 30000);
