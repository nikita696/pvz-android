import { describe, expect, it } from 'vitest';

import { parseWorkspaceBackup, serializeWorkspaceBackup } from './backup';
import { calculateSalary } from './calculations';
import type { AppState, SalarySummary } from './types';

// Permutation invariance of the payroll ledger (fix plan 2026-11-27, §1, §3,
// §5 scenarios 5, 10, 11; decisions §9).
//
// Target model: calculateSalary is a ledger "accrued − paid − deductions"
// over the whole period up to the cutoff, with a signed balance:
// due = max(0, balance), credit = max(0, −balance). Summation is commutative,
// so the order of records in `payments` and `shifts` must not change the
// SalarySummary at all — not by a kopeck, not in any field.
//
// These tests are written against the target model. On the pre-fix code part
// of them fail by design (the old window-from-latest-payment + slice(1)
// logic depends on array order); that red signal is expected and must not be
// "fixed" by weakening the expectations.

const MONTH = '2026-09';
const CUTOFF = '2026-09-22';

const NIKITA_ID = 'emp-nikita';
const SASHA_ID = 'emp-sasha';

// Non-trivial fixture:
// - 2 employees, 10 shifts, including a joint day 2026-09-19 (fraction 1/2);
// - 6 payments for Nikita+Sasha: a partial payment, two payments on the same
//   day (2026-09-20), a deduction, and a backdated payment (paidAt 2026-09-15
//   deliberately placed near the end of the array, after later-dated ones —
//   array order is intentionally NOT date order);
// - explicit rateHistory on both employees, so backup normalization has
//   nothing to synthesize.
//
// Target-model totals at cutoff 2026-09-22:
// - Nikita: accrued 15 750 (3000+3000+3000+1250+2500+3000), paid 14 500,
//   deductions 1 000, balance +250, due 250, credit 0, workedShifts 5.5.
// - Sasha: accrued 10 250 (3000+3000+1250+3000), paid 4 000, deductions 0,
//   balance +6 250, due 6 250, credit 0, workedShifts 3.5.
function buildState(): AppState {
  return {
    location: { id: 'main', name: 'ПВЗ Инвариантность' },
    employees: [
      {
        id: NIKITA_ID,
        name: 'Никита',
        dailyRate: 3000,
        weekdayRate: 3000,
        weekendRate: 2500,
        rateHistory: [
          { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
          { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
        ],
        color: '#7c3aed',
        active: true,
        createdAt: '2026-09-01T00:00:00.000Z',
      },
      {
        id: SASHA_ID,
        name: 'Саша',
        dailyRate: 3000,
        weekdayRate: 3000,
        weekendRate: 2500,
        rateHistory: [
          { effectiveFrom: '1970-01-01', weekdayRate: 2500, weekendRate: 2500 },
          { effectiveFrom: '2026-09-14', weekdayRate: 3000, weekendRate: 2500 },
        ],
        color: '#0e7490',
        active: true,
        createdAt: '2026-09-01T00:00:00.000Z',
      },
    ],
    shifts: [
      { id: 'shift-n-0914', employeeId: NIKITA_ID, date: '2026-09-14' },
      { id: 'shift-n-0915', employeeId: NIKITA_ID, date: '2026-09-15' },
      { id: 'shift-n-0916', employeeId: NIKITA_ID, date: '2026-09-16' },
      { id: 'shift-s-0917', employeeId: SASHA_ID, date: '2026-09-17' },
      { id: 'shift-s-0918', employeeId: SASHA_ID, date: '2026-09-18' },
      { id: 'shift-n-0919', employeeId: NIKITA_ID, date: '2026-09-19' },
      { id: 'shift-s-0919', employeeId: SASHA_ID, date: '2026-09-19' },
      { id: 'shift-n-0920', employeeId: NIKITA_ID, date: '2026-09-20' },
      { id: 'shift-n-0921', employeeId: NIKITA_ID, date: '2026-09-21' },
      { id: 'shift-s-0922', employeeId: SASHA_ID, date: '2026-09-22' },
    ],
    payments: [
      {
        id: 'pay-nikita-partial',
        employeeId: NIKITA_ID,
        amount: 8000,
        paidAt: '2026-09-16',
        kind: 'payment',
        comment: 'частичная выплата',
      },
      {
        id: 'pay-nikita-settle-a',
        employeeId: NIKITA_ID,
        amount: 3000,
        paidAt: '2026-09-20',
        kind: 'payment',
        comment: 'расчёт, часть 1',
      },
      {
        id: 'pay-nikita-settle-b',
        employeeId: NIKITA_ID,
        amount: 1500,
        paidAt: '2026-09-20',
        kind: 'payment',
        comment: 'расчёт, часть 2',
      },
      {
        id: 'pay-nikita-deduction',
        employeeId: NIKITA_ID,
        amount: 1000,
        paidAt: '2026-09-18',
        kind: 'deduction',
        comment: 'удержание',
      },
      {
        id: 'pay-nikita-backdated',
        employeeId: NIKITA_ID,
        amount: 2000,
        paidAt: '2026-09-15',
        kind: 'payment',
        comment: 'аванс задним числом',
      },
      {
        id: 'pay-sasha-partial',
        employeeId: SASHA_ID,
        amount: 4000,
        paidAt: '2026-09-20',
        kind: 'payment',
        comment: 'частичная выплата',
      },
    ],
    dayNotes: [
      {
        date: '2026-09-19',
        comment: 'совместная смена',
        updatedAt: '2026-09-19T12:00:00.000Z',
      },
    ],
  };
}

function summariesFor(state: AppState): SalarySummary[] {
  return state.employees.map((employee) => calculateSalary(state, employee, MONTH, CUTOFF));
}

/** All permutations, generated deterministically (recursive, index order). */
function allPermutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) {
    return [[...items]];
  }

  const result: T[][] = [];
  for (let index = 0; index < items.length; index += 1) {
    const rest = [...items.slice(0, index), ...items.slice(index + 1)];
    for (const tail of allPermutations(rest)) {
      result.push([items[index], ...tail]);
    }
  }
  return result;
}

/** Deterministic PRNG (mulberry32) — same shuffles on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

/** Fixed set of shift orders: reversed, a rotation, and seeded shuffles. */
function deterministicShiftOrders<T>(items: readonly T[]): T[][] {
  const random = mulberry32(20260927);
  const orders: T[][] = [
    [...items].reverse(),
    [...items.slice(3), ...items.slice(0, 3)],
  ];
  for (let count = 0; count < 24; count += 1) {
    orders.push(shuffled(items, random));
  }
  return orders;
}

describe('payroll permutation invariance', () => {
  it('matches the target ledger totals on the base fixture', () => {
    const [nikita, sasha] = summariesFor(buildState());

    expect(nikita).toMatchObject({
      employeeId: NIKITA_ID,
      workedShifts: 5.5,
      accrued: 15750,
      paid: 14500,
      deductions: 1000,
      paidAndDeductions: 15500,
      due: 250,
    });
    // balance/credit arrive with the ledger model (§1, §9); asserted via
    // toMatchObject so this file also compiles against the pre-fix types.
    expect(nikita).toMatchObject({ balance: 250, credit: 0 });

    expect(sasha).toMatchObject({
      employeeId: SASHA_ID,
      workedShifts: 3.5,
      accrued: 10250,
      paid: 4000,
      deductions: 0,
      paidAndDeductions: 4000,
      due: 6250,
    });
    expect(sasha).toMatchObject({ balance: 6250, credit: 0 });
  });

  it('gives a bitwise identical SalarySummary for every permutation of payments', () => {
    const base = buildState();
    const baseline = summariesFor(base);

    const permutations = allPermutations(base.payments);
    // 6 payments — the full permutation space, no sampling.
    expect(permutations).toHaveLength(720);

    for (const payments of permutations) {
      expect(summariesFor({ ...base, payments })).toEqual(baseline);
    }
  });

  it('gives a bitwise identical SalarySummary for deterministic permutations of shifts', () => {
    const base = buildState();
    const baseline = summariesFor(base);

    for (const shifts of deterministicShiftOrders(base.shifts)) {
      expect(summariesFor({ ...base, shifts })).toEqual(baseline);
      // Combined disorder: shuffled shifts together with reversed payments.
      expect(
        summariesFor({ ...base, shifts, payments: [...base.payments].reverse() }),
      ).toEqual(baseline);
    }
  });

  it('delete → restore at the end of the payments array is an identity', () => {
    const base = buildState();
    const baseline = summariesFor(base);

    // One of the two same-day settlement payments: in the base order it sits
    // in the middle of the array; delete + re-add moves it to the very end.
    const target = base.payments.find((payment) => payment.id === 'pay-nikita-settle-a');
    expect(target).toBeDefined();

    const restoredPayments = [
      ...base.payments.filter((payment) => payment.id !== target?.id),
      target as NonNullable<typeof target>,
    ];
    // The order really changed — otherwise the identity would be vacuous.
    expect(restoredPayments.map((payment) => payment.id)).not.toEqual(
      base.payments.map((payment) => payment.id),
    );

    expect(summariesFor({ ...base, payments: restoredPayments })).toEqual(baseline);
  });

  it('backup round-trip preserves every SalarySummary', () => {
    const base = buildState();
    const baseline = summariesFor(base);

    const restored = parseWorkspaceBackup(
      serializeWorkspaceBackup(base, new Date('2026-09-27T00:00:00.000Z')),
    ).state;

    expect(summariesFor(restored)).toEqual(baseline);
    for (const employee of base.employees) {
      const restoredEmployee = restored.employees.find((item) => item.id === employee.id);
      expect(restoredEmployee).toBeDefined();
      expect(calculateSalary(restored, restoredEmployee as typeof employee, MONTH, CUTOFF)).toEqual(
        calculateSalary(base, employee, MONTH, CUTOFF),
      );
    }
  });

  it('a zero-amount payment or deduction changes no figure in any SalarySummary', () => {
    const base = buildState();
    const baseline = summariesFor(base);

    // The zero payment is dated after the latest real payment (2026-09-20):
    // a domain-level defence in depth — even if such a record reaches the
    // calculator, it must be a no-op for every number (§5 scenario 10).
    const withZeroes: AppState = {
      ...base,
      payments: [
        ...base.payments,
        {
          id: 'pay-nikita-zero',
          employeeId: NIKITA_ID,
          amount: 0,
          paidAt: '2026-09-21',
          kind: 'payment',
          comment: 'нулевой платёж',
        },
        {
          id: 'pay-sasha-zero-deduction',
          employeeId: SASHA_ID,
          amount: 0,
          paidAt: '2026-09-21',
          kind: 'deduction',
          comment: 'нулевое удержание',
        },
      ],
    };

    expect(summariesFor(withZeroes)).toEqual(baseline);
  });
});
