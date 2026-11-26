import type { AppState, Employee, SalarySummary, Shift } from './types';

export function monthKeyFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function isoDateFromLocalDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isInMonth(date: string, month: string): boolean {
  return date.startsWith(`${month}-`);
}

export function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ₽`;
}

export function getMonthShifts(state: AppState, month: string): Shift[] {
  return state.shifts.filter((shift) => isInMonth(shift.date, month));
}

export function getShiftFraction(state: AppState, shift: Shift): number {
  // Share by fact of work: 1/N, where N is the number of distinct employees
  // (by employeeId) who have a shift on this date — regardless of the active
  // flag. Duplicate shift records for the same employee do not change N.
  const employeeIdsOnDate = new Set(
    state.shifts
      .filter((candidate) => candidate.date === shift.date)
      .map((candidate) => candidate.employeeId),
  );

  return employeeIdsOnDate.size > 0 ? 1 / employeeIdsOnDate.size : 1;
}

/** One shift per unique (employeeId, date) pair — duplicates collapse to one. */
function uniqueEmployeeShifts(state: AppState, employeeId: string): Shift[] {
  const seenDates = new Set<string>();
  const unique: Shift[] = [];

  for (const shift of state.shifts) {
    if (shift.employeeId !== employeeId || seenDates.has(shift.date)) {
      continue;
    }
    seenDates.add(shift.date);
    unique.push(shift);
  }

  return unique;
}

export function getEmployeeMonthShiftCounts(
  state: AppState,
  employeeId: string,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): { total: number; worked: number } {
  const monthShifts = uniqueEmployeeShifts(state, employeeId).filter((shift) =>
    isInMonth(shift.date, month),
  );

  return {
    total: monthShifts.reduce((sum, shift) => sum + getShiftFraction(state, shift), 0),
    worked: monthShifts
      .filter((shift) => shift.date <= cutoffDate)
      .reduce((sum, shift) => sum + getShiftFraction(state, shift), 0),
  };
}

export function getEmployeeWorkedShiftCount(
  state: AppState,
  employeeId: string,
  cutoffDate = isoDateFromLocalDate(),
): number {
  return uniqueEmployeeShifts(state, employeeId)
    .filter((shift) => shift.date <= cutoffDate)
    .reduce((sum, shift) => sum + getShiftFraction(state, shift), 0);
}

export function getEmployeeFirstShiftDate(state: AppState, employeeId: string): string | null {
  return (
    state.shifts
      .filter((shift) => shift.employeeId === employeeId)
      .map((shift) => shift.date)
      .sort()[0] ?? null
  );
}

export function getDayNoteByDate(state: AppState, date: string): string {
  return state.dayNotes.find((note) => note.date === date)?.comment ?? '';
}

export function hasShift(state: AppState, employeeId: string, date: string): boolean {
  return state.shifts.some((shift) => shift.employeeId === employeeId && shift.date === date);
}

export function getLatestPaymentDate(
  state: AppState,
  employeeId: string,
  cutoffDate = isoDateFromLocalDate(),
): string | null {
  return (
    state.payments
      .filter(
        (payment) =>
          payment.employeeId === employeeId &&
          payment.kind !== 'deduction' &&
          payment.paidAt <= cutoffDate,
      )
      .map((payment) => payment.paidAt)
      .sort()
      .at(-1) ?? null
  );
}

export function calculateSalary(
  state: AppState,
  employee: Employee,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): SalarySummary {
  // month is kept in the public signature for compatibility. Payroll is a
  // continuous ledger and must not reset when the calendar month changes.
  void month;

  // Ledger over the whole period through the cutoff: every unique
  // (employeeId, date) shift accrues, every payment and deduction counts in
  // full. No windows from the latest payment date, no checkpoint payment —
  // getLatestPaymentDate is informational only and takes no part here.
  const employeeShifts = uniqueEmployeeShifts(state, employee.id).filter(
    (shift) => shift.date <= cutoffDate,
  );

  const workedShifts = employeeShifts.reduce(
    (sum, shift) => sum + getShiftFraction(state, shift),
    0,
  );

  const accrued = employeeShifts.reduce(
    (sum, shift) => sum + getEmployeeShiftRate(employee, shift.date) * getShiftFraction(state, shift),
    0,
  );

  const paid = state.payments
    .filter(
      (payment) =>
        payment.employeeId === employee.id &&
        payment.kind === 'payment' &&
        payment.paidAt <= cutoffDate,
    )
    .reduce((sum, payment) => sum + payment.amount, 0);

  const deductions = state.payments
    .filter(
      (payment) =>
        payment.employeeId === employee.id &&
        payment.kind === 'deduction' &&
        payment.paidAt <= cutoffDate,
    )
    .reduce((sum, payment) => sum + payment.amount, 0);

  const paidAndDeductions = paid + deductions;
  const balance = accrued - paid - deductions;

  return {
    employeeId: employee.id,
    workedShifts,
    dailyRate: employee.dailyRate,
    accrued,
    paid,
    deductions,
    paidAndDeductions,
    balance,
    credit: Math.max(0, -balance),
    due: Math.max(0, balance),
  };
}

export function calculateTotalDue(
  state: AppState,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): number {
  return state.employees
    .filter((employee) => employee.active)
    .reduce((sum, employee) => sum + calculateSalary(state, employee, month, cutoffDate).due, 0);
}

export function getShiftCountByDate(state: AppState, date: string): number {
  // Distinct employees with a shift on the date, regardless of active.
  return new Set(
    state.shifts.filter((shift) => shift.date === date).map((shift) => shift.employeeId),
  ).size;
}

export function getEmployeeShiftRate(employee: Employee, date: string): number {
  let weekdayRate = employee.weekdayRate ?? employee.dailyRate;
  let weekendRate = employee.weekendRate ?? employee.dailyRate;

  const history = [...(employee.rateHistory ?? [])].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom),
  );

  for (const change of history) {
    if (change.effectiveFrom > date) {
      break;
    }
    weekdayRate = change.weekdayRate;
    weekendRate = change.weekendRate;
  }

  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 || weekday === 6 ? weekendRate : weekdayRate;
}
