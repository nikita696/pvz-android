import { describe, expect, it } from 'vitest';

import { calculateSalary, calculateTotalDue } from './calculations';
import type { AppState, Employee } from './types';

// Волна A, итерация 2: страж бага №3 — calculateTotalDue фильтрует только
// employee.active, и долг архивного сотрудника выпадает из итога по точке.
// Все цифры посчитаны по книге волны 1: accrued — по истории ставок,
// доля смены 1/N по различным сотрудникам со сменой на дату (независимо
// от active), due = max(0, accrued − paid − deductions).

const CUTOFF = '2026-05-11';
const MONTH = '2026-05';

function employee(partial: Partial<Employee> & { id: string }): Employee {
  return {
    name: partial.id,
    dailyRate: 0,
    color: '#7c3aed',
    active: true,
    createdAt: '2026-05-01T00:00:00.000Z',
    ...partial,
  };
}

describe('calculateTotalDue — архивные сотрудники (волна A, итерация 2)', () => {
  it('T1: долг архивного сотрудника входит в итог по точке', () => {
    // Активная Анна: ставка 2500/2500 с 1970-01-01.
    //   2026-05-04 (пн, одна) — 2500; 2026-05-05 (вт, одна) — 2500;
    //   2026-05-08 (пт, вдвоём с Борисом, доля 0.5) — 1250.
    //   accrued 6250, выплата 1000 → due 5250.
    // Архивный Борис: история 1970-01-01 — 2000/2000, с 2026-05-01 — 3000/3000.
    //   2026-05-06 (ср, один) — 3000; 2026-05-07 (чт, один) — 3000;
    //   2026-05-08 (пт, вдвоём с Анной, доля 0.5) — 1500.
    //   accrued 7500, выплат нет → due 7500.
    // Итог по точке после фикса: 5250 + 7500 = 12750.
    const anna = employee({
      id: 't1-active',
      name: 'Анна',
      dailyRate: 2500,
      weekdayRate: 2500,
      weekendRate: 2500,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
      active: true,
    });
    const boris = employee({
      id: 't1-archived',
      name: 'Борис',
      dailyRate: 3000,
      weekdayRate: 3000,
      weekendRate: 3000,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2000, weekendRate: 2000 },
        { effectiveFrom: '2026-05-01', weekdayRate: 3000, weekendRate: 3000 },
      ],
      active: false,
    });
    const state: AppState = {
      location: { id: 'main', name: 'Основной пункт' },
      employees: [anna, boris],
      shifts: [
        { id: 't1-s1', employeeId: anna.id, date: '2026-05-04' },
        { id: 't1-s2', employeeId: anna.id, date: '2026-05-05' },
        { id: 't1-s3', employeeId: anna.id, date: '2026-05-08' },
        { id: 't1-s4', employeeId: boris.id, date: '2026-05-06' },
        { id: 't1-s5', employeeId: boris.id, date: '2026-05-07' },
        { id: 't1-s6', employeeId: boris.id, date: '2026-05-08' },
      ],
      payments: [
        { id: 't1-p1', employeeId: anna.id, amount: 1000, paidAt: '2026-05-10', kind: 'payment', comment: 'аванс' },
      ],
      dayNotes: [],
    };

    expect(calculateSalary(state, anna, MONTH, CUTOFF).due).toBe(5250);
    expect(calculateSalary(state, boris, MONTH, CUTOFF).due).toBe(7500);
    expect(calculateTotalDue(state, MONTH, CUTOFF)).toBe(12750);
  });

  it('T2: архивные с due = 0 и с кредитом итог не меняют', () => {
    // Активная Анна: одна смена 2026-05-04 по 2500 → due 2500.
    // Архивный «закрытый»: смена 2026-05-05 по 2000, выплата 2000 → due 0.
    // Архивный «кредитный»: смена 2026-05-06 по 2000, выплата 3500 →
    //   balance −1500 (кредит), due 0.
    // Итог равен итогу только по активным — 2500 — и до, и после фикса.
    const anna = employee({
      id: 't2-active',
      name: 'Анна',
      dailyRate: 2500,
      weekdayRate: 2500,
      weekendRate: 2500,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
      active: true,
    });
    const settled = employee({
      id: 't2-archived-settled',
      name: 'Закрытый',
      dailyRate: 2000,
      weekdayRate: 2000,
      weekendRate: 2000,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2000, weekendRate: 2000 }],
      active: false,
    });
    const creditor = employee({
      id: 't2-archived-credit',
      name: 'Кредитный',
      dailyRate: 2000,
      weekdayRate: 2000,
      weekendRate: 2000,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2000, weekendRate: 2000 }],
      active: false,
    });
    const state: AppState = {
      location: { id: 'main', name: 'Основной пункт' },
      employees: [anna, settled, creditor],
      shifts: [
        { id: 't2-s1', employeeId: anna.id, date: '2026-05-04' },
        { id: 't2-s2', employeeId: settled.id, date: '2026-05-05' },
        { id: 't2-s3', employeeId: creditor.id, date: '2026-05-06' },
      ],
      payments: [
        { id: 't2-p1', employeeId: settled.id, amount: 2000, paidAt: '2026-05-10', kind: 'payment', comment: 'расчёт' },
        { id: 't2-p2', employeeId: creditor.id, amount: 3500, paidAt: '2026-05-10', kind: 'payment', comment: 'переплата' },
      ],
      dayNotes: [],
    };

    expect(calculateSalary(state, settled, MONTH, CUTOFF).due).toBe(0);
    expect(calculateSalary(state, creditor, MONTH, CUTOFF)).toMatchObject({ due: 0, credit: 1500 });
    expect(calculateTotalDue(state, MONTH, CUTOFF)).toBe(2500);
  });

  it('T3: только активные — поведение байт-в-байт как сценарий расчёта 6750', () => {
    // Независимый страж сценария из calculations.test.ts:426 (ожидание 6750).
    // ВАЖНО: дословная фикстура того теста содержит АРХИВНОГО сотрудника со
    // сменой 2026-05-02 и собственным due 500 — дословная копия с ожиданием
    // 6750 после фикса бага №3 по построению невозможна (дала бы 7250).
    // Здесь та же книга и те же цифры, но второй участник смены 2026-05-02 —
    // АКТИВНЫЙ сотрудник с нулевой ставкой: доля Анны 0.5 сохранена,
    // его собственный due — 0, все сотрудники активны.
    // Анна: 04-30 — 2500; 05-02 (доля 0.5) — 1250; 05-03 — 2500; 05-11 — 2500;
    //   accrued 8750, paid 1700, deductions 300 → due 6750.
    const anna = employee({
      id: 'emp-1',
      name: 'Анна',
      dailyRate: 2500,
      weekdayRate: 2500,
      weekendRate: 2500,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
      active: true,
    });
    const zeroRatePartner = employee({
      id: 'emp-zero',
      name: 'Партнёр',
      dailyRate: 0,
      weekdayRate: 0,
      weekendRate: 0,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 0, weekendRate: 0 }],
      active: true,
    });
    const state: AppState = {
      location: { id: 'main', name: 'Основной пункт' },
      employees: [anna, zeroRatePartner],
      shifts: [
        { id: 'shift-1', employeeId: 'emp-1', date: '2026-05-02' },
        { id: 'shift-2', employeeId: 'emp-1', date: '2026-05-03' },
        { id: 'shift-today', employeeId: 'emp-1', date: '2026-05-11' },
        { id: 'shift-future', employeeId: 'emp-1', date: '2026-05-12' },
        { id: 'shift-partner', employeeId: 'emp-zero', date: '2026-05-02' },
        { id: 'shift-old', employeeId: 'emp-1', date: '2026-04-30' },
      ],
      payments: [
        { id: 'pay-1', employeeId: 'emp-1', amount: 1000, paidAt: '2026-05-10', kind: 'payment', comment: 'аванс' },
        { id: 'deduction-1', employeeId: 'emp-1', amount: 300, paidAt: '2026-05-11', kind: 'deduction', comment: 'штраф' },
        { id: 'pay-old', employeeId: 'emp-1', amount: 700, paidAt: '2026-04-10', kind: 'payment', comment: 'прошлая выплата' },
        { id: 'pay-future', employeeId: 'emp-1', amount: 9999, paidAt: '2026-05-12', kind: 'payment', comment: 'будущая выплата' },
        { id: 'deduction-future', employeeId: 'emp-1', amount: 9999, paidAt: '2026-05-13', kind: 'deduction', comment: 'будущий штраф' },
      ],
      dayNotes: [],
    };

    expect(calculateSalary(state, anna, MONTH, CUTOFF)).toMatchObject({ accrued: 8750, due: 6750 });
    expect(calculateTotalDue(state, MONTH, CUTOFF)).toBe(6750);
  });
});
