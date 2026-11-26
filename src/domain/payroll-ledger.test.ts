import { describe, expect, it } from 'vitest';

import { calculateSalary, getShiftFraction } from './calculations';
import type { AppState, Employee, SalaryPayment, Shift } from './types';

// Изолированные фикстуры красной волны по разделу 5 плана
// docs/payroll-fix-plan-2026-11-27.md (сценарии 1–4, 6, 7, 8, 11).
// Целевая модель — книга «начислено − выплачено − удержано» за весь период
// ≤ cutoff: balance = accrued − paid − deductions, due = max(0, balance),
// credit = max(0, −balance). На старом чекпоинт-коде эти тесты падают по
// цифрам — это ожидаемый красный набор, а не дефект фикстур.
//
// Профиль: будни 3000 ₽, выходные 2500 ₽, история ставок
// [{1970-01-01: 2500/2500}, {2026-09-14: 3000/2500}].
// Базовая неделя: 14 (пн) + 15 (вт) + 16 (ср) будни и 19 (сб) = 11 500 ₽.

const RATE_HISTORY = [
  { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
  { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
];

function makeEmployee(id: string, overrides: Partial<Employee> = {}): Employee {
  return {
    id,
    name: id,
    dailyRate: 3000,
    weekdayRate: 3000,
    weekendRate: 2500,
    rateHistory: RATE_HISTORY.map((entry) => ({ ...entry })),
    color: '#123456',
    active: true,
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function shiftsFor(employeeId: string, dates: string[]): Shift[] {
  return dates.map((date, index) => ({
    id: `${employeeId}-shift-${index}-${date}`,
    employeeId,
    date,
  }));
}

function payment(
  id: string,
  employeeId: string,
  amount: number,
  paidAt: string,
  kind: SalaryPayment['kind'] = 'payment',
): SalaryPayment {
  return { id, employeeId, amount, paidAt, kind, comment: '' };
}

function makeState(
  employees: Employee[],
  shifts: Shift[],
  payments: SalaryPayment[],
): AppState {
  return {
    location: { id: 'main', name: 'Основной пункт' },
    employees,
    shifts,
    payments,
    dayNotes: [],
  };
}

const WEEK_DATES = ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-19'];

describe('payroll ledger (plan scenarios)', () => {
  it('scenario 1: a partial payment leaves the unpaid remainder due', () => {
    const nikita = makeEmployee('nikita');
    const state = makeState(
      [nikita],
      shiftsFor('nikita', WEEK_DATES),
      [payment('pay-partial', 'nikita', 8000, '2026-09-20')],
    );

    const salary = calculateSalary(state, nikita, '2026-09', '2026-09-20');

    expect(salary.accrued).toBe(11500);
    expect(salary.paid).toBe(8000);
    expect(salary.deductions).toBe(0);
    expect(salary.balance).toBe(3500);
    expect(salary.credit).toBe(0);
    expect(salary.due).toBe(3500);
    expect(salary.rateGap).toBe(false);
  });

  it('scenario 1b: a shift on the payment day itself is accrued, not swallowed', () => {
    const nikita = makeEmployee('nikita');
    const state = makeState(
      [nikita],
      shiftsFor('nikita', [...WEEK_DATES, '2026-09-20']),
      [payment('pay-partial', 'nikita', 8000, '2026-09-20')],
    );

    const salary = calculateSalary(state, nikita, '2026-09', '2026-09-20');

    // 20.09 — воскресенье, выходная ставка 2500 ₽ поверх недели 11 500 ₽.
    expect(salary.accrued).toBe(14000);
    expect(salary.paid).toBe(8000);
    expect(salary.balance).toBe(6000);
    expect(salary.due).toBe(6000);
  });

  it('scenario 2: a backdated advance reduces the balance like any payment', () => {
    const nikita = makeEmployee('nikita');
    const state = makeState(
      [nikita],
      shiftsFor('nikita', [...WEEK_DATES, '2026-09-21']),
      [
        payment('pay-advance', 'nikita', 2000, '2026-09-15'),
        payment('pay-settlement', 'nikita', 11500, '2026-09-20'),
      ],
    );

    const salary = calculateSalary(state, nikita, '2026-09', '2026-09-21');

    expect(salary.accrued).toBe(14500);
    expect(salary.paid).toBe(13500);
    expect(salary.balance).toBe(1000);
    expect(salary.due).toBe(1000);
  });

  it('scenario 3: an overpayment becomes credit and is absorbed by later shifts', () => {
    const nikita = makeEmployee('nikita');
    const overpaidState = makeState(
      [nikita],
      shiftsFor('nikita', WEEK_DATES),
      [payment('pay-over', 'nikita', 15000, '2026-09-20')],
    );

    const overpaid = calculateSalary(overpaidState, nikita, '2026-09', '2026-09-20');

    expect(overpaid.accrued).toBe(11500);
    expect(overpaid.paid).toBe(15000);
    expect(overpaid.balance).toBe(-3500);
    expect(overpaid.credit).toBe(3500);
    expect(overpaid.due).toBe(0);

    const afterShiftState = makeState(
      [nikita],
      shiftsFor('nikita', [...WEEK_DATES, '2026-09-21']),
      [payment('pay-over', 'nikita', 15000, '2026-09-20')],
    );

    const afterShift = calculateSalary(afterShiftState, nikita, '2026-09', '2026-09-21');

    // Смена 21.09 (пн, 3000 ₽) зачитывает кредит: −3500 + 3000 = −500.
    expect(afterShift.accrued).toBe(14500);
    expect(afterShift.balance).toBe(-500);
    expect(afterShift.credit).toBe(500);
    expect(afterShift.due).toBe(0);
  });

  it('scenario 4: two payments on the settlement day count in full, in either order', () => {
    const nikita = makeEmployee('nikita');
    const shifts = shiftsFor('nikita', [...WEEK_DATES, '2026-09-21']);
    const orders: SalaryPayment[][] = [
      [
        payment('pay-a', 'nikita', 11500, '2026-09-21'),
        payment('pay-b', 'nikita', 2500, '2026-09-21'),
      ],
      [
        payment('pay-b', 'nikita', 2500, '2026-09-21'),
        payment('pay-a', 'nikita', 11500, '2026-09-21'),
      ],
    ];

    for (const payments of orders) {
      const salary = calculateSalary(
        makeState([nikita], shifts, payments),
        nikita,
        '2026-09',
        '2026-09-21',
      );

      expect(salary.accrued).toBe(14500);
      expect(salary.paid).toBe(14000);
      expect(salary.balance).toBe(500);
      expect(salary.due).toBe(500);
    }
  });

  it('scenario 4b: a deduction entered first on the settlement day is counted once, in either order', () => {
    const nikita = makeEmployee('nikita');
    const shifts = shiftsFor('nikita', WEEK_DATES);
    const orders: SalaryPayment[][] = [
      [
        payment('ded-first', 'nikita', 1000, '2026-09-20', 'deduction'),
        payment('pay-settle', 'nikita', 11500, '2026-09-20'),
      ],
      [
        payment('pay-settle', 'nikita', 11500, '2026-09-20'),
        payment('ded-first', 'nikita', 1000, '2026-09-20', 'deduction'),
      ],
    ];

    for (const payments of orders) {
      const salary = calculateSalary(
        makeState([nikita], shifts, payments),
        nikita,
        '2026-09',
        '2026-09-20',
      );

      expect(salary.accrued).toBe(11500);
      expect(salary.paid).toBe(11500);
      expect(salary.deductions).toBe(1000);
      expect(salary.balance).toBe(-1000);
      expect(salary.credit).toBe(1000);
      expect(salary.due).toBe(0);
    }
  });

  it('scenario 6: archiving a partner mid-period does not rewrite the share history', () => {
    const nikita = makeEmployee('nikita');
    const sasha = makeEmployee('sasha');
    // 10 совместных будней: 14–18 и 21–25 сентября, все по ставке 3000 ₽.
    const jointDates = [
      '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18',
      '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25',
    ];
    const shifts = [...shiftsFor('nikita', jointDates), ...shiftsFor('sasha', jointDates)];

    const beforeState = makeState([nikita, sasha], shifts, []);
    const archivedSasha = { ...sasha, active: false };
    const afterState = makeState([nikita, archivedSasha], shifts, []);

    const before = calculateSalary(beforeState, nikita, '2026-09', '2026-09-25');
    const after = calculateSalary(afterState, nikita, '2026-09', '2026-09-25');

    // Доля по факту работы: 10 × 3000 × 1/2 = 15 000 ₽ до и после архивации.
    expect(before.accrued).toBe(15000);
    expect(after).toEqual(before);
    expect(after.accrued).toBe(15000);
  });

  it('scenario 7: three employees on one day split the rate in thirds', () => {
    const nikita = makeEmployee('nikita');
    const sasha = makeEmployee('sasha');
    const third = makeEmployee('third');
    const employees = [nikita, sasha, third];
    const shifts = [
      ...shiftsFor('nikita', ['2026-09-14']),
      ...shiftsFor('sasha', ['2026-09-14']),
      ...shiftsFor('third', ['2026-09-14']),
    ];
    const state = makeState(employees, shifts, []);

    expect(getShiftFraction(state, shifts[0])).toBeCloseTo(1 / 3);

    for (const employee of employees) {
      const salary = calculateSalary(state, employee, '2026-09', '2026-09-14');
      expect(salary.workedShifts).toBeCloseTo(1 / 3);
      expect(salary.accrued).toBeCloseTo(1000);
      expect(salary.due).toBeCloseTo(1000);
    }
  });

  it('scenario 8: the first rate-history entry applies backwards and flags rateGap', () => {
    const employee = makeEmployee('nikita', {
      rateHistory: [{ effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 }],
    });
    const state = makeState(
      [employee],
      // 09.09 — среда (будни), 12.09 — суббота (выходные), обе раньше первой записи.
      shiftsFor('nikita', ['2026-09-09', '2026-09-12']),
      [],
    );

    const salary = calculateSalary(state, employee, '2026-09', '2026-09-12');

    expect(salary.accrued).toBe(3000 + 2500);
    expect(salary.accrued).toBe(5500);
    expect(salary.rateGap).toBe(true);
  });

  it('scenario 8b: an empty rate history falls back to the current rates', () => {
    const employee = makeEmployee('nikita', { rateHistory: [] });
    const state = makeState(
      [employee],
      shiftsFor('nikita', ['2026-09-09', '2026-09-12']),
      [],
    );

    const salary = calculateSalary(state, employee, '2026-09', '2026-09-12');

    // Фолбэк на текущие ставки профиля: будни 3000 ₽ + выходные 2500 ₽.
    expect(salary.accrued).toBe(5500);
    // История пуста при наличии смен — недостоверность расчёта помечается.
    expect(salary.rateGap).toBe(true);
  });

  it('scenario 11: a deduction dated before the payment still reduces the due', () => {
    const nikita = makeEmployee('nikita');
    const state = makeState(
      [nikita],
      shiftsFor('nikita', WEEK_DATES),
      [
        payment('ded-early', 'nikita', 1000, '2026-09-15', 'deduction'),
        payment('pay-partial', 'nikita', 8500, '2026-09-20'),
      ],
    );

    const salary = calculateSalary(state, nikita, '2026-09', '2026-09-20');

    expect(salary.accrued).toBe(11500);
    expect(salary.paid).toBe(8500);
    expect(salary.deductions).toBe(1000);
    expect(salary.balance).toBe(2000);
    expect(salary.due).toBe(2000);
  });
});
