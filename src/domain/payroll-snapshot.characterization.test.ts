import { describe, expect, it } from 'vitest';

import { calculateSalary, getLatestPaymentDate } from './calculations';
import type { AppState } from './types';

// ХАРАКТЕРИЗАЦИЯ, НЕ ЭТАЛОН.
//
// Фикстура реального снапшота Neon на 21.09.2026 (переехала сюда из
// calculations.test.ts по разделу 4 плана docs/payroll-fix-plan-2026-11-27.md).
//
// ВНИМАНИЕ: фикстура НЕПОЛНА. В ней есть только смены сентября, а выплаты
// (41 500 ₽) покрывают в том числе конец августа — смен августа в фикстуре
// нет. Поэтому баланс −7 000 ₽ (кредит) — это характеризация поведения
// НОВОЙ книжной модели на обрезанной фикстуре, а НЕ эталон реальности и не
// утверждение, что в проде существует переплата 7 000 ₽. Зелёным эталоном
// этот тест делать нельзя (раздел 9 плана, решение 2). На живых данных
// решает shadow-сверка полного состояния, а не эта фикстура.

const nikita = {
  id: '743a27fb-d1cd-46cd-8bac-d106b5b1b996',
  name: 'Никита',
  dailyRate: 2500,
  weekdayRate: 3000,
  weekendRate: 2500,
  rateHistory: [
    { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
    { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
  ],
  color: '#a8d5ba',
  active: true,
  createdAt: '2026-05-01T00:00:00.000Z',
};

const sasha = {
  id: '8ad20885-a3fe-4b7a-9951-8bfcac2e42e9',
  name: 'Саша',
  dailyRate: 2500,
  weekdayRate: 3000,
  weekendRate: 2500,
  rateHistory: [
    { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
    { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
  ],
  color: '#a8d5ba',
  active: true,
  createdAt: '2026-05-01T00:00:00.000Z',
};

const septemberState: AppState = {
  location: { id: 'main', name: 'Основной пункт' },
  employees: [nikita, sasha],
  shifts: [
    ...[
      '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-06',
      '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-13',
      '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-20',
      '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-25',
      '2026-09-27', '2026-09-28', '2026-09-29', '2026-09-30',
    ].map((date, index) => ({ id: `nikita-${index}`, employeeId: nikita.id, date })),
    ...[
      '2026-09-04', '2026-09-05', '2026-09-10', '2026-09-11',
      '2026-09-12', '2026-09-17', '2026-09-18', '2026-09-19',
      '2026-09-24', '2026-09-25', '2026-09-26',
    ].map((date, index) => ({ id: `sasha-${index}`, employeeId: sasha.id, date })),
  ],
  payments: [
    { id: 'p-0906', employeeId: nikita.id, amount: 12500, paidAt: '2026-09-06', kind: 'payment', comment: 'СБП' },
    { id: 'p-0912', employeeId: nikita.id, amount: 2500, paidAt: '2026-09-12', kind: 'payment', comment: 'СБП' },
    { id: 'p-0913a', employeeId: nikita.id, amount: 7500, paidAt: '2026-09-13', kind: 'payment', comment: 'СБП' },
    { id: 'p-0913b', employeeId: nikita.id, amount: 7500, paidAt: '2026-09-13', kind: 'payment', comment: 'СБП' },
    { id: 'p-0920', employeeId: nikita.id, amount: 11500, paidAt: '2026-09-20', kind: 'payment', comment: 'Спб (будни по 3000₽)' },
  ],
  dayNotes: [],
};

describe('September 21 snapshot — characterization of the ledger model', () => {
  it('characterizes the new ledger model on the truncated September 21 fixture', () => {
    expect(getLatestPaymentDate(septemberState, nikita.id, '2026-09-21')).toBe('2026-09-20');

    const salary = calculateSalary(septemberState, nikita, '2026-09', '2026-09-21');

    // Смены Никиты ≤ 21.09: 13 смен, пересечений с Сашей до cutoff нет
    // (общий день 25.09 — после cutoff), все доли = 1.
    // До 14.09: 8 смен × 2500 ₽ = 20 000 ₽; с 14.09: 14–16.09 будни
    // 3 × 3000 ₽ + 20.09 вс 2500 ₽ + 21.09 пн 3000 ₽ = 14 500 ₽.
    expect(salary.workedShifts).toBe(13);
    expect(salary.accrued).toBe(34500);
    // Все пять выплат ≤ cutoff: 12500 + 2500 + 7500 + 7500 + 11500.
    expect(salary.paid).toBe(41500);
    expect(salary.deductions).toBe(0);
    expect(salary.paidAndDeductions).toBe(41500);
    // Отрицательное сальдо здесь — следствие неполноты фикстуры (см.
    // заголовок файла), а не вывод о реальной переплате.
    expect(salary.balance).toBe(-7000);
    expect(salary.credit).toBe(7000);
    expect(salary.due).toBe(0);
  });
});
