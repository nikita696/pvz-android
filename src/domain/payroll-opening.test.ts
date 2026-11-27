import { describe, expect, it } from 'vitest';

import { InvalidBackupError, normalizeImportedState } from './backup';
import { calculateArchivedTotalDue, calculateSalary, calculateTotalDue, getShiftFraction } from './calculations';
import type { AppState, Employee, OpeningBalance, SalaryPayment, Shift } from './types';

// Волна B: начальное сальдо (OpeningBalance) по схеме Айи
// (~/workspace/bridge/aya/aya-pvz-opening.md). Номера тестов — номера
// тестов схемы. Порядок схемы: ядро 1, 2, 4, 5 → 8 → остальные.

const flatEmployee = (partial: Partial<Employee> & { id: string }): Employee => ({
  name: partial.id,
  dailyRate: 3000,
  weekdayRate: 3000,
  weekendRate: 3000,
  rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 3000, weekendRate: 3000 }],
  color: '#7c3aed',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...partial,
});

const shift = (id: string, employeeId: string, date: string): Shift => ({ id, employeeId, date });

const pay = (
  id: string,
  employeeId: string,
  amount: number,
  paidAt: string,
  kind: SalaryPayment['kind'] = 'payment',
): SalaryPayment => ({ id, employeeId, amount, paidAt, kind, comment: '' });

const opening = (employeeId: string, asOf: string, amount: number): OpeningBalance => ({
  employeeId,
  asOf,
  amount,
  comment: '',
  createdAt: '2026-01-01T00:00:00.000Z',
});

function makeState(partial: Partial<AppState> & { employees: Employee[] }): AppState {
  return {
    location: { id: 'main', name: 'Основной пункт' },
    shifts: [],
    payments: [],
    dayNotes: [],
    ...partial,
  };
}

describe('opening balance (схема Айи, волна B)', () => {
  it('1: регресс — без openings цифры общей фикстуры прежние, opening 0, openingAsOf null', () => {
    // Та же фикстура, что в calculations.test.ts (cutoff 2026-05-11).
    const employee = flatEmployee({
      id: 'emp-1',
      name: 'Анна',
      dailyRate: 2500,
      weekdayRate: 2500,
      weekendRate: 2500,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
    });
    const archived = flatEmployee({
      id: 'emp-archived',
      name: 'Архив',
      dailyRate: 1000,
      weekdayRate: undefined,
      weekendRate: undefined,
      rateHistory: undefined,
      active: false,
    });
    const state = makeState({
      employees: [employee, archived],
      shifts: [
        shift('shift-1', 'emp-1', '2026-05-02'),
        shift('shift-2', 'emp-1', '2026-05-03'),
        shift('shift-today', 'emp-1', '2026-05-11'),
        shift('shift-future', 'emp-1', '2026-05-12'),
        shift('shift-archived', 'emp-archived', '2026-05-02'),
        shift('shift-old', 'emp-1', '2026-04-30'),
      ],
      payments: [
        pay('pay-1', 'emp-1', 1000, '2026-05-10'),
        pay('deduction-1', 'emp-1', 300, '2026-05-11', 'deduction'),
        pay('pay-old', 'emp-1', 700, '2026-04-10'),
        pay('pay-future', 'emp-1', 9999, '2026-05-12'),
      ],
    });

    const salary = calculateSalary(state, employee, '2026-05', '2026-05-11');

    expect(salary.accrued).toBe(8750);
    expect(salary.paid).toBe(1700);
    expect(salary.deductions).toBe(300);
    expect(salary.balance).toBe(6750);
    expect(salary.due).toBe(6750);
    expect(salary.opening).toBe(0);
    expect(salary.openingAsOf).toBeNull();
    expect(salary.ignoredBeforeOpening).toEqual({ shifts: 0, payments: 0 });
    // Следствие правила 6 на этой же фикстуре: выплата 700 ₽ от 2026-04-10
    // раньше первой смены (2026-04-30) — книга честно помечает suspect.
    expect(salary.openingSuspect).toBe(true);
  });

  it('2: плюсовое сальдо — история до asOf не влияет на balance, ignoredBeforeOpening её считает', () => {
    const employee = flatEmployee({ id: 'emp-1' });
    const state = makeState({
      employees: [employee],
      shifts: [
        shift('before', 'emp-1', '2026-05-04'),
        shift('after-1', 'emp-1', '2026-05-11'),
        shift('after-2', 'emp-1', '2026-05-12'),
      ],
      payments: [
        pay('pay-before', 'emp-1', 1000, '2026-05-05'),
        pay('pay-after', 'emp-1', 2000, '2026-05-13'),
      ],
      openings: [opening('emp-1', '2026-05-10', 5000)],
    });

    const salary = calculateSalary(state, employee, '2026-05', '2026-05-13');

    expect(salary.opening).toBe(5000);
    expect(salary.openingAsOf).toBe('2026-05-10');
    expect(salary.accrued).toBe(6000);
    expect(salary.paid).toBe(2000);
    expect(salary.balance).toBe(9000);
    expect(salary.due).toBe(9000);
    expect(salary.ignoredBeforeOpening).toEqual({ shifts: 1, payments: 1 });
    expect(salary.openingSuspect).toBe(false);
  });

  it('3: минусовое сальдо (аванс) — due уменьшается, при перекрытии растёт credit', () => {
    const employee = flatEmployee({
      id: 'emp-1',
      dailyRate: 2000,
      weekdayRate: 2000,
      weekendRate: 2000,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2000, weekendRate: 2000 }],
    });
    const state = makeState({
      employees: [employee],
      shifts: [shift('after', 'emp-1', '2026-05-11')],
      openings: [opening('emp-1', '2026-05-10', -3000)],
    });

    const salary = calculateSalary(state, employee, '2026-05', '2026-05-11');

    // Без сальдо due был бы 2000; аванс −3000 перекрывает начисленное.
    expect(salary.opening).toBe(-3000);
    expect(salary.accrued).toBe(2000);
    expect(salary.balance).toBe(-1000);
    expect(salary.due).toBe(0);
    expect(salary.credit).toBe(1000);
  });

  it('4: граница включительная — смена и выплата ровно в asOf считаются, за день до — нет', () => {
    const employee = flatEmployee({
      id: 'emp-1',
      dailyRate: 1000,
      weekdayRate: 1000,
      weekendRate: 1000,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 1000, weekendRate: 1000 }],
    });
    const state = makeState({
      employees: [employee],
      shifts: [
        shift('day-before', 'emp-1', '2026-05-09'),
        shift('on-asof', 'emp-1', '2026-05-10'),
      ],
      payments: [
        pay('pay-before', 'emp-1', 500, '2026-05-09'),
        pay('pay-on-asof', 'emp-1', 300, '2026-05-10'),
      ],
      openings: [opening('emp-1', '2026-05-10', 0)],
    });

    const salary = calculateSalary(state, employee, '2026-05', '2026-05-10');

    expect(salary.openingAsOf).toBe('2026-05-10');
    expect(salary.accrued).toBe(1000);
    expect(salary.paid).toBe(300);
    expect(salary.balance).toBe(700);
    expect(salary.ignoredBeforeOpening).toEqual({ shifts: 1, payments: 1 });
  });

  it('5: будущее сальдо (asOf > cutoff) — результат как без opening', () => {
    const employee = flatEmployee({ id: 'emp-1' });
    const base = {
      employees: [employee],
      shifts: [
        shift('s1', 'emp-1', '2026-05-11'),
        shift('s2', 'emp-1', '2026-05-12'),
      ],
      payments: [pay('p1', 'emp-1', 2000, '2026-05-13')],
    };
    const withoutOpening = calculateSalary(makeState(base), employee, '2026-05', '2026-05-13');
    const withFutureOpening = calculateSalary(
      makeState({ ...base, openings: [opening('emp-1', '2026-06-01', 5000)] }),
      employee,
      '2026-05',
      '2026-05-13',
    );

    expect(withFutureOpening.opening).toBe(0);
    expect(withFutureOpening.openingAsOf).toBeNull();
    expect(withFutureOpening).toEqual(withoutOpening);
  });

  it('6: rateGap считается только по сменам после asOf', () => {
    const employee = flatEmployee({
      id: 'emp-1',
      rateHistory: [{ effectiveFrom: '2026-05-10', weekdayRate: 3000, weekendRate: 3000 }],
    });
    const base = {
      employees: [employee],
      shifts: [
        shift('early', 'emp-1', '2026-05-01'),
        shift('late', 'emp-1', '2026-05-11'),
      ],
    };

    // Смена 2026-05-01 раньше первой ставки — без сальдо это rateGap.
    expect(calculateSalary(makeState(base), employee, '2026-05', '2026-05-11').rateGap).toBe(true);
    // Сальдо на 2026-05-10 закрыло старую смену: её ставка больше не риск.
    const withOpening = calculateSalary(
      makeState({ ...base, openings: [opening('emp-1', '2026-05-10', 0)] }),
      employee,
      '2026-05',
      '2026-05-11',
    );
    expect(withOpening.rateGap).toBe(false);
  });

  it('7: доля смены не меняется — напарник до asOf не трогает мою долю после', () => {
    const me = flatEmployee({ id: 'me' });
    const partner = flatEmployee({ id: 'partner' });
    const state = makeState({
      employees: [me, partner],
      shifts: [
        shift('partner-early', 'partner', '2026-05-02'),
        shift('mine-late', 'me', '2026-05-12'),
        shift('partner-late', 'partner', '2026-05-12'),
      ],
      openings: [opening('me', '2026-05-10', 0)],
    });

    const myLateShift = state.shifts.find((candidate) => candidate.id === 'mine-late') as Shift;
    expect(getShiftFraction(state, myLateShift)).toBe(0.5);
    expect(calculateSalary(state, me, '2026-05', '2026-05-12').accrued).toBe(1500);
    // Напарник моего сальдо не замечает: 3000 (один на дате) + 1500 (доля).
    expect(calculateSalary(state, partner, '2026-05', '2026-05-12').accrued).toBe(4500);
  });

  it('8: сентябрь — выплата раньше первой смены без сальдо suspect, с сальдо отсечена', () => {
    const employee = flatEmployee({ id: 'emp-1' });
    const base = {
      employees: [employee],
      shifts: [
        shift('first', 'emp-1', '2026-09-10'),
        shift('second', 'emp-1', '2026-09-11'),
      ],
      payments: [pay('early-pay', 'emp-1', 7000, '2026-09-01')],
    };

    // Cutoff до первой смены: начисленного ещё нет, выплата висит минусом.
    const suspect = calculateSalary(makeState(base), employee, '2026-09', '2026-09-09');
    expect(suspect.openingSuspect).toBe(true);
    expect(suspect.balance).toBe(-7000);

    // Сальдо +7000 на дату первой смены: выплата раньше asOf отсечена,
    // баланс — сальдо плюс начисленное после.
    const settled = calculateSalary(
      makeState({ ...base, openings: [opening('emp-1', '2026-09-10', 7000)] }),
      employee,
      '2026-09',
      '2026-09-11',
    );
    expect(settled.openingSuspect).toBe(false);
    expect(settled.paid).toBe(0);
    expect(settled.accrued).toBe(6000);
    expect(settled.balance).toBe(7000 + 6000);
    expect(settled.ignoredBeforeOpening).toEqual({ shifts: 0, payments: 1 });
  });

  it('9: итог по точке включает архивного с due (фикс №3, коммит a777728)', () => {
    const archived = flatEmployee({
      id: 'archived',
      dailyRate: 2000,
      weekdayRate: 2000,
      weekendRate: 2000,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2000, weekendRate: 2000 }],
      active: false,
    });
    const active = flatEmployee({ id: 'active' });
    const state = makeState({
      employees: [archived, active],
      shifts: [shift('arch-shift', 'archived', '2026-05-04')],
    });

    expect(calculateTotalDue(state, '2026-05', '2026-05-11')).toBe(2000);
    expect(calculateArchivedTotalDue(state, '2026-05', '2026-05-11')).toBe(2000);
  });

  it('приёмка: живой сценарий Никиты — хвост 11 000 до 22.11, сальдо на 23.11 даёт ровно 9 000', () => {
    // Ground truth Ника: выплата 11 500 в вс 22.11.2026 — полный расчёт.
    // До неё в книге начислено 22 500 (7 смен соло + 1 вдвоём с напарником),
    // разница 11 000 — исторический хвост выплат мимо приложения: без
    // сальдо приложение показывает 20 000 вместо настоящих 9 000.
    const nikita = flatEmployee({ id: 'nikita', name: 'Никита' });
    const partner = flatEmployee({ id: 'partner', name: 'Саша' });
    const soloDays = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10'];
    const base = {
      employees: [nikita, partner],
      shifts: [
        ...soloDays.map((date, index) => shift(`solo-${index}`, 'nikita', date)),
        shift('shared-nikita', 'nikita', '2026-11-11'),
        shift('shared-partner', 'partner', '2026-11-11'),
        shift('after-1', 'nikita', '2026-11-23'),
        shift('after-2', 'nikita', '2026-11-24'),
        shift('after-3', 'nikita', '2026-11-25'),
      ],
      payments: [pay('settlement', 'nikita', 11500, '2026-11-22')],
    };

    const broken = calculateSalary(makeState(base), nikita, '2026-11', '2026-11-25');
    expect(broken.accrued).toBe(31500);
    expect(broken.due).toBe(20000);

    const fixed = calculateSalary(
      makeState({ ...base, openings: [opening('nikita', '2026-11-23', 0)] }),
      nikita,
      '2026-11',
      '2026-11-25',
    );
    expect(fixed.opening).toBe(0);
    expect(fixed.openingAsOf).toBe('2026-11-23');
    expect(fixed.accrued).toBe(9000);
    expect(fixed.paid).toBe(0);
    expect(fixed.due).toBe(9000);
    expect(fixed.ignoredBeforeOpening).toEqual({ shifts: 8, payments: 1 });
  });
});

describe('opening balance: импорт (тест 10 схемы)', () => {
  const rawBase = {
    location: { name: 'ПВЗ' },
    employees: [
      {
        id: 'emp-1',
        name: 'Анна',
        dailyRate: 2500,
        color: '#7c3aed',
        active: true,
        createdAt: '2026-05-01T00:00:00.000Z',
      },
    ],
    shifts: [],
    payments: [],
    dayNotes: [],
  };

  it('10а: легаси без openings даёт []', () => {
    expect(normalizeImportedState(rawBase).openings).toEqual([]);
  });

  it('10б: amount строкой "5000" превращается в число 5000', () => {
    const state = normalizeImportedState({
      ...rawBase,
      openings: [{ employeeId: 'emp-1', asOf: '2026-05-10', amount: '5000', comment: 'перенос' }],
    });

    expect(state.openings).toHaveLength(1);
    expect(state.openings?.[0]).toMatchObject({ employeeId: 'emp-1', asOf: '2026-05-10', amount: 5000 });
  });

  it('10в: amount "abc" — отказ', () => {
    expect(() =>
      normalizeImportedState({
        ...rawBase,
        openings: [{ employeeId: 'emp-1', asOf: '2026-05-10', amount: 'abc' }],
      }),
    ).toThrow(InvalidBackupError);
  });

  it('10г: неверная дата asOf — отказ', () => {
    expect(() =>
      normalizeImportedState({
        ...rawBase,
        openings: [{ employeeId: 'emp-1', asOf: '2026-02-30', amount: 5000 }],
      }),
    ).toThrow(InvalidBackupError);
  });

  it('10д: два opening одного сотрудника — остаётся последний', () => {
    const state = normalizeImportedState({
      ...rawBase,
      openings: [
        { employeeId: 'emp-1', asOf: '2026-05-01', amount: 100 },
        { employeeId: 'emp-1', asOf: '2026-05-10', amount: 200 },
      ],
    });

    expect(state.openings).toHaveLength(1);
    expect(state.openings?.[0]).toMatchObject({ asOf: '2026-05-10', amount: 200 });
  });
});
