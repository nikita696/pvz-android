import { describe, expect, it } from 'vitest';

import {
  calculateSalary,
  calculateTotalDue,
  getDayNoteByDate,
  getEmployeeFirstShiftDate,
  getEmployeeMonthShiftCounts,
  getEmployeeWorkedShiftCount,
  getLatestPaymentDate,
  getShiftCountByDate,
  getShiftFraction,
  hasShift,
} from './calculations';
import type { AppState } from './types';

// Переписано по разделу 4 плана docs/payroll-fix-plan-2026-11-27.md:
// целевая модель — книга «начислено − выплачено − удержано» за весь период
// ≤ cutoff, знаковое сальдо (balance/credit), доля смены 1/N по различным
// сотрудникам со сменой на дату независимо от active, счётчики — по
// уникальным парам (сотрудник, дата).
// На общей фикстуре ниже (cutoff 2026-05-11): accrued 8750 ₽ (смена
// 2026-05-02 — вдвоём с архивным напарником, доля 0.5), paid 1700 ₽,
// deductions 300 ₽, due = 6750 ₽.
// Снапшот 21.09 из этого файла убран: он переехал в
// payroll-snapshot.characterization.test.ts как характеризация, не эталон.

const state: AppState = {
  location: { id: 'main', name: 'Основной пункт' },
  employees: [
    {
      id: 'emp-1',
      name: 'Анна',
      dailyRate: 2500,
      weekdayRate: 2500,
      weekendRate: 2500,
      rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 }],
      color: '#a8d5ba',
      active: true,
      createdAt: '2026-05-01T00:00:00.000Z',
    },
    {
      id: 'emp-archived',
      name: 'Архив',
      dailyRate: 1000,
      color: '#f0dd92',
      active: false,
      createdAt: '2026-05-02T00:00:00.000Z',
    },
  ],
  shifts: [
    { id: 'shift-1', employeeId: 'emp-1', date: '2026-05-02' },
    { id: 'shift-2', employeeId: 'emp-1', date: '2026-05-03' },
    { id: 'shift-today', employeeId: 'emp-1', date: '2026-05-11' },
    { id: 'shift-future', employeeId: 'emp-1', date: '2026-05-12' },
    { id: 'shift-archived', employeeId: 'emp-archived', date: '2026-05-02' },
    { id: 'shift-old', employeeId: 'emp-1', date: '2026-04-30' },
  ],
  payments: [
    {
      id: 'pay-1',
      employeeId: 'emp-1',
      amount: 1000,
      paidAt: '2026-05-10',
      kind: 'payment',
      comment: 'аванс',
    },
    {
      id: 'deduction-1',
      employeeId: 'emp-1',
      amount: 300,
      paidAt: '2026-05-11',
      kind: 'deduction',
      comment: 'штраф',
    },
    {
      id: 'pay-old',
      employeeId: 'emp-1',
      amount: 700,
      paidAt: '2026-04-10',
      kind: 'payment',
      comment: 'прошлая выплата',
    },
    {
      id: 'pay-future',
      employeeId: 'emp-1',
      amount: 9999,
      paidAt: '2026-05-12',
      kind: 'payment',
      comment: 'будущая выплата',
    },
    {
      id: 'deduction-future',
      employeeId: 'emp-1',
      amount: 9999,
      paidAt: '2026-05-13',
      kind: 'deduction',
      comment: 'будущий штраф',
    },
  ],
  dayNotes: [
    {
      date: '2026-05-11',
      comment: 'замена',
      updatedAt: '2026-05-11T12:00:00.000Z',
    },
  ],
};

describe('payroll calculators', () => {
  it('calculates the ledger balance over the whole period through the cutoff date', () => {
    const salary = calculateSalary(state, state.employees[0], '2026-05', '2026-05-11');

    // Дата последнего платежа остаётся информационной, период она не закрывает.
    expect(getLatestPaymentDate(state, 'emp-1', '2026-05-11')).toBe('2026-05-10');
    // Смены ≤ cutoff: 04-30 (1), 05-02 (0.5 — вдвоём с архивным), 05-03 (1), 05-11 (1).
    expect(salary.workedShifts).toBe(3.5);
    expect(salary.accrued).toBe(8750);
    // Все платежи ≤ cutoff, включая «прошлую выплату» 700 ₽ от 2026-04-10.
    expect(salary.paid).toBe(1700);
    expect(salary.deductions).toBe(300);
    expect(salary.paidAndDeductions).toBe(2000);
    expect(salary.balance).toBe(6750);
    expect(salary.credit).toBe(0);
    expect(salary.due).toBe(6750);
  });

  it('keeps payroll independent from the selected calendar month', () => {
    const maySalary = calculateSalary(state, state.employees[0], '2026-05', '2026-05-11');
    const aprilSalary = calculateSalary(state, state.employees[0], '2026-04', '2026-05-11');

    expect(aprilSalary).toEqual(maySalary);
  });

  it('uses the rate that was effective on each shift date', () => {
    const employee = {
      ...state.employees[0],
      weekdayRate: 3000,
      weekendRate: 3200,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-05-03', weekdayRate: 3000, weekendRate: 3200 },
      ],
    };

    // Изолированная фикстура без чекпоинта: книга считает все смены ≤ cutoff.
    // 2026-05-02 (сб) — старая выходная ставка 2500 ₽;
    // 2026-05-03 (вс) — новая выходная ставка 3200 ₽.
    const historicalState: AppState = {
      ...state,
      employees: [employee],
      shifts: [
        { id: 'rate-before', employeeId: employee.id, date: '2026-05-02' },
        { id: 'rate-after', employeeId: employee.id, date: '2026-05-03' },
      ],
      payments: [],
    };

    expect(calculateSalary(historicalState, employee, '2026-05', '2026-05-03').accrued).toBe(
      2500 + 3200,
    );
    expect(calculateSalary(historicalState, employee, '2026-05', '2026-05-03').accrued).toBe(5700);
  });

  it('splits a double shift into half a shift and half pay for each employee on that date', () => {
    const secondEmployee = {
      ...state.employees[0],
      id: 'emp-2',
      name: 'Саша',
      color: '#123456',
    };
    const doubleShiftState: AppState = {
      ...state,
      employees: [state.employees[0], secondEmployee, state.employees[1]],
      shifts: [
        ...state.shifts,
        { id: 'shift-double', employeeId: 'emp-2', date: '2026-05-11' },
      ],
    };

    expect(getShiftFraction(doubleShiftState, doubleShiftState.shifts[2])).toBe(0.5);
    // Доля по факту: 05-02 — 0.5 (архивный напарник считается), 05-11 — 0.5.
    expect(
      getEmployeeMonthShiftCounts(doubleShiftState, 'emp-1', '2026-05', '2026-05-11'),
    ).toEqual({
      total: 3,
      worked: 2,
    });

    const salary = calculateSalary(
      doubleShiftState,
      doubleShiftState.employees[0],
      '2026-05',
      '2026-05-11',
    );

    // Книга по всем сменам ≤ cutoff: 2500 + 1250 + 2500 + 1250 = 7500 ₽.
    expect(salary.workedShifts).toBe(3);
    expect(salary.accrued).toBe(7500);
    expect(salary.due).toBe(5500);
  });

  it('carries an overpayment forward as credit instead of starting a new payroll period', () => {
    const nikita = {
      ...state.employees[0],
      id: 'nikita',
      name: 'Никита',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const sasha = {
      ...state.employees[0],
      id: 'sasha',
      name: 'Саша',
      color: '#123456',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const septemberState: AppState = {
      ...state,
      employees: [nikita, sasha, state.employees[1]],
      shifts: [
        { id: 'sep-20', employeeId: 'nikita', date: '2026-09-20' },
        { id: 'sep-21', employeeId: 'nikita', date: '2026-09-21' },
        { id: 'sep-25-n', employeeId: 'nikita', date: '2026-09-25' },
        { id: 'sep-25-s', employeeId: 'sasha', date: '2026-09-25' },
        { id: 'sep-22', employeeId: 'nikita', date: '2026-09-22' },
      ],
      payments: [
        {
          id: 'sep-payment',
          employeeId: 'nikita',
          amount: 11500,
          paidAt: '2026-09-20',
          kind: 'payment',
          comment: 'СБП',
        },
      ],
    };

    const salary = calculateSalary(septemberState, nikita, '2026-09', '2026-09-21');

    expect(getLatestPaymentDate(septemberState, 'nikita', '2026-09-21')).toBe('2026-09-20');
    // Смены ≤ cutoff: 20.09 (вс, 2500 ₽) и 21.09 (пн, 3000 ₽) — обе в книге,
    // включая смену в день выплаты. Выплата 11 500 ₽ больше начисленного —
    // разница не сгорает, а становится кредитом.
    expect(salary.workedShifts).toBe(2);
    expect(salary.accrued).toBe(5500);
    expect(salary.paid).toBe(11500);
    expect(salary.balance).toBe(-6000);
    expect(salary.credit).toBe(6000);
    expect(salary.due).toBe(0);
  });

  it('counts every same-day payment in full against the ledger balance', () => {
    const nikita = {
      ...state.employees[0],
      id: 'nikita-same-day',
      name: 'Никита',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const sameDayState: AppState = {
      ...state,
      employees: [nikita],
      shifts: [{ id: 'shift-0927', employeeId: nikita.id, date: '2026-09-27' }],
      payments: [
        { id: 'checkpoint', employeeId: nikita.id, amount: 13000, paidAt: '2026-09-27', kind: 'payment', comment: 'Свод баланса' },
        { id: 'settlement', employeeId: nikita.id, amount: 2500, paidAt: '2026-09-27', kind: 'payment', comment: 'Свод баланса' },
      ],
    };

    // Никакого «первый платёж дня — чекпоинт»: оба платежа вычитаются
    // целиком, смена в день выплаты начисляется (27.09 — вс, 2500 ₽).
    expect(calculateSalary(sameDayState, nikita, '2026-09', '2026-09-27')).toMatchObject({
      workedShifts: 1,
      accrued: 2500,
      paid: 15500,
      deductions: 0,
      paidAndDeductions: 15500,
      balance: -13000,
      credit: 13000,
      due: 0,
    });
  });

  it('matches the current Neon September 27 same-day settlement as a signed balance', () => {
    const nikita = {
      ...state.employees[0],
      id: '743a27fb-d1cd-46cd-8bac-d106b5b1b996',
      name: 'Никита',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const currentState: AppState = {
      ...state,
      employees: [nikita],
      shifts: [{ id: 'shift-0927', employeeId: nikita.id, date: '2026-09-27' }],
      payments: [
        { id: 'checkpoint', employeeId: nikita.id, amount: 13000, paidAt: '2026-09-27', kind: 'payment', comment: 'Нал' },
        { id: 'settlement', employeeId: nikita.id, amount: 2500, paidAt: '2026-09-27', kind: 'payment', comment: 'Свод баланса' },
      ],
    };

    expect(getLatestPaymentDate(currentState, nikita.id, '2026-09-27')).toBe('2026-09-27');
    expect(calculateSalary(currentState, nikita, '2026-09', '2026-09-27')).toMatchObject({
      workedShifts: 1,
      accrued: 2500,
      paid: 15500,
      deductions: 0,
      paidAndDeductions: 15500,
      balance: -13000,
      credit: 13000,
      due: 0,
    });
    expect(calculateTotalDue(currentState, '2026-09', '2026-09-27')).toBe(0);
  });

  it('counts all deductions in the ledger, whenever they are dated', () => {
    const nikita = {
      ...state.employees[0],
      id: 'nikita-deduction',
      name: 'Никита',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const deductionState: AppState = {
      ...state,
      employees: [nikita],
      shifts: [
        { id: 'shift-0927', employeeId: nikita.id, date: '2026-09-27' },
        { id: 'shift-0928', employeeId: nikita.id, date: '2026-09-28' },
        { id: 'shift-0929', employeeId: nikita.id, date: '2026-09-29' },
        { id: 'shift-0930', employeeId: nikita.id, date: '2026-09-30' },
      ],
      payments: [
        { id: 'checkpoint', employeeId: nikita.id, amount: 13000, paidAt: '2026-09-27', kind: 'payment', comment: 'Нал' },
        { id: 'settlement', employeeId: nikita.id, amount: 2500, paidAt: '2026-09-27', kind: 'payment', comment: 'Свод баланса' },
        { id: 'deduction', employeeId: nikita.id, amount: 1000, paidAt: '2026-09-29', kind: 'deduction', comment: 'Штраф за чемодан' },
      ],
    };

    // Начислено: 2500 (вс) + 3 × 3000 (будни) = 11 500 ₽; выплачено 15 500 ₽
    // и удержано 1000 ₽ — сальдо уходит в кредит, а не обнуляет долг молча.
    expect(calculateSalary(deductionState, nikita, '2026-09', '2026-09-30')).toMatchObject({
      workedShifts: 4,
      accrued: 11500,
      paid: 15500,
      deductions: 1000,
      paidAndDeductions: 16500,
      balance: -5000,
      credit: 5000,
      due: 0,
    });
  });

  it('keeps the Sunday shift in the ledger when a Sunday payout covers the week', () => {
    const nikita = {
      ...state.employees[0],
      id: 'nikita-week-boundary',
      name: 'Никита',
      weekdayRate: 3000,
      weekendRate: 2500,
      rateHistory: [
        { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
        { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
      ],
    };
    const weekBoundaryState: AppState = {
      ...state,
      employees: [nikita],
      shifts: [
        { id: 'paid-sunday', employeeId: nikita.id, date: '2026-10-25' },
        { id: 'new-week-monday', employeeId: nikita.id, date: '2026-10-26' },
      ],
      payments: [
        { id: 'sunday-checkpoint', employeeId: nikita.id, amount: 11500, paidAt: '2026-10-25', kind: 'payment', comment: 'ЗП за неделю по воскресенье включительно' },
      ],
    };

    // Границы недели в книге нет: воскресенье 25.10 (2500 ₽) и понедельник
    // 26.10 (3000 ₽) оба начислены, выплата 11 500 ₽ даёт кредит 6000 ₽.
    expect(calculateSalary(weekBoundaryState, nikita, '2026-10', '2026-10-26')).toMatchObject({
      workedShifts: 2,
      accrued: 5500,
      paid: 11500,
      deductions: 0,
      paidAndDeductions: 11500,
      balance: -6000,
      credit: 6000,
      due: 0,
    });
    expect(calculateSalary(weekBoundaryState, nikita, '2026-09', '2026-10-26')).toMatchObject({
      workedShifts: 2,
      accrued: 5500,
      due: 0,
    });
  });

  it('checks if a shift is already marked', () => {
    expect(hasShift(state, 'emp-1', '2026-05-02')).toBe(true);
    expect(hasShift(state, 'emp-1', '2026-05-04')).toBe(false);
  });

  it('sums total employee debt using the same ledger formula', () => {
    // Было 6750 (только активная Анна). После фикса бага №3 в итог входит
    // и архивный сотрудник: его смена 2026-05-02 — доля 0.5 (вдвоём с Анной),
    // ставка 1000 ₽ (истории нет, fallback на dailyRate) → accrued/due 500 ₽.
    // Итого по точке: 6750 + 500 = 7250.
    expect(calculateTotalDue(state, '2026-05', '2026-05-11')).toBe(7250);
  });

  it('counts employees on a date by fact of shift, including archived ones', () => {
    // 2026-05-02 работали emp-1 и emp-archived: пара (сотрудник, дата)
    // считается независимо от флага active.
    expect(getShiftCountByDate(state, '2026-05-02')).toBe(2);
  });

  it('counts worked employee shifts cumulatively through today', () => {
    // 1 (04-30) + 0.5 (05-02, доля по факту) + 1 (05-03) + 1 (05-11).
    expect(getEmployeeWorkedShiftCount(state, 'emp-1', '2026-05-11')).toBe(3.5);
  });

  it('counts all worked employee shifts through today', () => {
    expect(getEmployeeWorkedShiftCount(state, 'emp-1', '2026-05-11')).toBe(3.5);
  });

  it('finds employee first shift date', () => {
    expect(getEmployeeFirstShiftDate(state, 'emp-1')).toBe('2026-04-30');
    expect(getEmployeeFirstShiftDate(state, 'unknown')).toBeNull();
  });

  it('finds day notes by selected date', () => {
    expect(getDayNoteByDate(state, '2026-05-11')).toBe('замена');
    expect(getDayNoteByDate(state, '2026-05-12')).toBe('');
  });
});
