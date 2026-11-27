export const EMPLOYEE_COLOR_PALETTE = [
  '#7c3aed',
  '#0e7490',
  '#b45309',
  '#2563eb',
  '#dc2626',
  '#db2777',
  '#65a30d',
] as const;

export interface Location {
  id: string;
  name: string;
}

export interface EmployeeRateChange {
  effectiveFrom: string;
  weekdayRate: number;
  weekendRate: number;
}

export interface Employee {
  id: string;
  name: string;
  dailyRate: number;
  /** Rate for Monday-Friday. Falls back to dailyRate for old local data. */
  weekdayRate?: number;
  /** Rate for Saturday-Sunday. Falls back to dailyRate for old local data. */
  weekendRate?: number;
  /** Historical rates, ordered by effectiveFrom ascending. */
  rateHistory?: EmployeeRateChange[];
  color: string;
  active: boolean;
  createdAt: string;
}

export interface Shift {
  id: string;
  employeeId: string;
  date: string;
}

export type PaymentKind = 'payment' | 'deduction';

export interface SalaryPayment {
  id: string;
  employeeId: string;
  amount: number;
  paidAt: string;
  kind: PaymentKind;
  comment: string;
}

export interface DayNote {
  date: string;
  comment: string;
  updatedAt: string;
}

/**
 * Начальное сальдо сотрудника (схема Айи, волна B): одна запись на
 * сотрудника (upsert). Сальдо задано на НАЧАЛО дня asOf и отсекает всю
 * историю до asOf: смены, выплаты и удержания раньше asOf в расчёт не
 * входят. Знак любой: + мы должны человеку, − переплата/аванс.
 * Отдельная сущность, а не PaymentKind: у выплаты знак всегда «минус»,
 * а сальдо ещё и отсекает историю — payments об исключениях не знают.
 */
export interface OpeningBalance {
  employeeId: string;
  asOf: string;
  amount: number;
  comment: string;
  createdAt: string;
}

export interface AppState {
  location: Location;
  employees: Employee[];
  shifts: Shift[];
  payments: SalaryPayment[];
  dayNotes: DayNote[];
  /** Optional: легаси-состояние без поля трактуется как []. */
  openings?: OpeningBalance[];
}

export interface SalarySummary {
  employeeId: string;
  workedShifts: number;
  dailyRate: number;
  accrued: number;
  paid: number;
  deductions: number;
  paidAndDeductions: number;
  balance: number;
  credit: number;
  due: number;
  /**
   * True when the calculation is not fully backed by rate history: either a
   * shift on/before the cutoff predates the first rate-history entry (its
   * rate is that entry applied backwards), or the history is empty while
   * shifts exist. Clears once a human adds a proper base entry.
   * With an opening balance only shifts on/after asOf are considered:
   * the opening already settled the older ones.
   */
  rateGap: boolean;
  /** Opening balance amount in force at the cutoff; 0 when none applies. */
  opening: number;
  /** asOf of the opening in force; null when none applies at the cutoff. */
  openingAsOf: string | null;
  /**
   * Ledger rows the opening cut off (dated before asOf, through the
   * cutoff): UI shows «N смен и M выплат до сальдо не считаются».
   */
  ignoredBeforeOpening: { shifts: number; payments: number };
  /**
   * True when there is no opening in force but a payment/deduction is
   * dated before the employee's first shift — history predates the book
   * (e.g. money moved off-app). UI prompts to enter the opening balance.
   */
  openingSuspect: boolean;
}

export type ApiAction =
  | { action: 'updateLocation'; name: string }
  | { action: 'addEmployee'; name: string; weekdayRate?: number; weekendRate?: number; dailyRate?: number; color?: string }
  | { action: 'updateEmployeeColor'; employeeId: string; color: string }
  | { action: 'updateEmployeeRates'; employeeId: string; weekdayRate: number; weekendRate: number; effectiveFrom: string }
  | { action: 'toggleShift'; employeeId: string; date: string }
  | { action: 'saveDayNote'; date: string; comment: string }
  | {
      action: 'addPayment';
      employeeId: string;
      amount: number;
      paidAt: string;
      kind?: PaymentKind;
      comment?: string;
    }
  | {
      action: 'updatePayment';
      id: string;
      employeeId: string;
      amount: number;
      paidAt: string;
      kind?: PaymentKind;
      comment?: string;
    }
  | { action: 'deletePayment'; id: string; employeeId: string; undoToken?: string }
  | { action: 'restoreDeletedPayment'; undoToken: string }
  | { action: 'archiveEmployee'; employeeId: string }
  | { action: 'restoreArchivedEmployee'; employeeId: string }
  | { action: 'deleteEmployee'; employeeId: string; undoToken?: string }
  | { action: 'restoreDeletedEmployee'; undoToken: string }
  | { action: 'setOpeningBalance'; employeeId: string; asOf: string; amount: number; comment?: string }
  | { action: 'clearOpeningBalance'; employeeId: string }
  | { action: 'importState'; state: AppState };
