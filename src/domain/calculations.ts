import { indexLedger } from './ledgerIndex';
import type { AppState, Employee, EmployeeRateChange, SalarySummary, Shift } from './types';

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

export function getEmployeeMonthShiftCounts(
  state: AppState,
  employeeId: string,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): { total: number; worked: number } {
  const { worked, total } = shiftStats(indexLedger(state), employeeId, month, cutoffDate);
  return { worked, total };
}

export function getEmployeeWorkedShiftCount(
  state: AppState,
  employeeId: string,
  cutoffDate = isoDateFromLocalDate(),
): number {
  return shiftStats(indexLedger(state), employeeId, cutoffDate.slice(0, 7), cutoffDate).lifetime;
}

export function shiftStats(
  index: ReturnType<typeof indexLedger>,
  employeeId: string,
  month: string,
  cutoffDate: string,
) {
  let total = 0;
  let worked = 0;
  let lifetime = 0;
  for (const shift of index.shifts.get(employeeId) ?? []) {
    const share = index.fraction(shift.date);
    if (shift.date <= cutoffDate) lifetime += share;
    if (isInMonth(shift.date, month)) {
      total += share;
      if (shift.date <= cutoffDate) worked += share;
    }
  }
  return { total, worked, lifetime };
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
  return summarizeEmployee(state, employee, cutoffDate, indexLedger(state));
}

function summarizeEmployee(
  state: AppState,
  employee: Employee,
  cutoffDate: string,
  index: ReturnType<typeof indexLedger>,
): SalarySummary {
  // Ledger over the whole period through the cutoff: every unique
  // (employeeId, date) shift accrues, every payment and deduction counts in
  // full. No windows from the latest payment date, no checkpoint payment —
  // getLatestPaymentDate is informational only and takes no part here.
  //
  // Opening balance (wave B, Aya's scheme): the record in force is the one
  // with asOf <= cutoff; a future asOf has not started yet and the ledger
  // counts as if there were none. An opening in force cuts off the
  // employee's OWN rows dated before asOf (the boundary day itself counts:
  // the balance is stated at the start of that day) and seeds the balance:
  // balance = opening + accrued − paid − deductions. Neighbours are never
  // affected — getShiftFraction still sees every shift on a date.
  const openingRecord =
    (state.openings ?? []).find(
      (opening) => opening.employeeId === employee.id && opening.asOf <= cutoffDate,
    ) ?? null;
  const asOf = openingRecord?.asOf ?? null;

  const shiftsThroughCutoff = (index.shifts.get(employee.id) ?? []).filter(
    (shift) => shift.date <= cutoffDate,
  );
  const employeeShifts = asOf
    ? shiftsThroughCutoff.filter((shift) => shift.date >= asOf)
    : shiftsThroughCutoff;

  const workedShifts = employeeShifts.reduce(
    (sum, shift) => sum + index.fraction(shift.date),
    0,
  );

  const rateHistory = sortedRateHistory(employee);
  const accrued = employeeShifts.reduce(
    (sum, shift) => sum + shiftRate(employee, shift.date, rateHistory) * index.fraction(shift.date),
    0,
  );

  const paymentsThroughCutoff = (index.payments.get(employee.id) ?? []).filter(
    (payment) => payment.paidAt <= cutoffDate,
  );
  const countedPayments = asOf
    ? paymentsThroughCutoff.filter((payment) => payment.paidAt >= asOf)
    : paymentsThroughCutoff;

  const paid = countedPayments
    .filter((payment) => payment.kind === 'payment')
    .reduce((sum, payment) => sum + payment.amount, 0);

  const deductions = countedPayments
    .filter((payment) => payment.kind === 'deduction')
    .reduce((sum, payment) => sum + payment.amount, 0);

  const paidAndDeductions = paid + deductions;
  const opening = openingRecord ? openingRecord.amount : 0;
  const balance = opening + accrued - paid - deductions;

  // rateGap (plan §9.1): the summary is not fully backed by rate history when
  // a shift through the cutoff predates the first history entry — its rate is
  // that entry applied backwards — or when the history is empty while shifts
  // exist and the current-rate fallback had to be used. Only counted shifts
  // are considered: an opening already settled the older ones, so their
  // rates are no longer a risk.
  const rateGap =
    employeeShifts.length > 0 &&
    (rateHistory.length === 0 ||
      employeeShifts.some((shift) => shift.date < rateHistory[0].effectiveFrom));

  // openingSuspect: money moved before the book starts — a payment or
  // deduction predates the employee's first shift and no opening in force
  // explains it. With no shifts at all, any counted payment is suspect.
  const firstShiftDate = index.firstDate.get(employee.id) ?? null;
  const openingSuspect =
    !openingRecord &&
    paymentsThroughCutoff.some(
      (payment) => firstShiftDate === null || payment.paidAt < firstShiftDate,
    );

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
    rateGap,
    opening,
    openingAsOf: openingRecord ? openingRecord.asOf : null,
    ignoredBeforeOpening: {
      shifts: openingRecord ? shiftsThroughCutoff.length - employeeShifts.length : 0,
      payments: openingRecord ? paymentsThroughCutoff.length - countedPayments.length : 0,
    },
    openingSuspect,
  };
}

export function calculatePayroll(state: AppState, cutoffDate: string) {
  const index = indexLedger(state);
  const rows = state.employees.map(employee => ({
    employee,
    salary: summarizeEmployee(state, employee, cutoffDate, index),
  }));
  return {
    index,
    rows,
    total: rows.reduce((sum, row) => sum + row.salary.due, 0),
    archived: rows.reduce((sum, row) => sum + (row.employee.active ? 0 : row.salary.due), 0),
  };
}

export type Payroll = ReturnType<typeof calculatePayroll>;

export function calculateTotalDue(
  state: AppState,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): number {
  void month;
  return calculatePayroll(state, cutoffDate).total;
}

/** Архивная составляющая итога: долг по !active сотрудникам, входящий в calculateTotalDue. */
export function calculateArchivedTotalDue(
  state: AppState,
  month: string,
  cutoffDate = isoDateFromLocalDate(),
): number {
  void month;
  return calculatePayroll(state, cutoffDate).archived;
}

export function getShiftCountByDate(state: AppState, date: string): number {
  // Distinct employees with a shift on the date, regardless of active.
  return new Set(
    state.shifts.filter((shift) => shift.date === date).map((shift) => shift.employeeId),
  ).size;
}

/**
 * Rate history in deterministic order: by effectiveFrom ascending; entries
 * sharing an effectiveFrom keep ascending source order, so the entry that
 * stands LATER in the source array sorts last and wins wherever a single
 * entry must be picked for that date (explicit index tie-break — does not
 * rely on sort stability alone).
 */
export function sortedRateHistory(employee: Employee): EmployeeRateChange[] {
  return (employee.rateHistory ?? [])
    .map((change, sourceIndex) => ({ change, sourceIndex }))
    .sort((a, b) => {
      const byEffectiveFrom = a.change.effectiveFrom.localeCompare(b.change.effectiveFrom);
      return byEffectiveFrom !== 0 ? byEffectiveFrom : a.sourceIndex - b.sourceIndex;
    })
    .map(({ change }) => change);
}

/**
 * The history entry governing a date: the last entry (in sortedRateHistory
 * order) with effectiveFrom <= date. When the date predates every entry, the
 * earliest entry applies backwards (plan §9.1) — among entries sharing the
 * earliest effectiveFrom, the later source entry, i.e. the one in force from
 * that date on. Returns null only when the history is empty/absent.
 */
function resolveRateChange(history: EmployeeRateChange[], date: string): EmployeeRateChange | null {
  if (history.length === 0) {
    return null;
  }

  let resolved: EmployeeRateChange | null = null;
  for (const change of history) {
    if (change.effectiveFrom > date) {
      break;
    }
    resolved = change;
  }
  if (resolved) {
    return resolved;
  }

  const earliestFrom = history[0].effectiveFrom;
  return history.filter((change) => change.effectiveFrom === earliestFrom).at(-1) ?? history[0];
}

export function getEmployeeShiftRate(employee: Employee, date: string): number {
  return shiftRate(employee, date, sortedRateHistory(employee));
}

function shiftRate(employee: Employee, date: string, history: EmployeeRateChange[]) {
  // With a non-empty history the calculator never starts from the current
  // cached rates: the resolved history entry alone decides. The cache is
  // only the fallback for an empty/absent history.
  const change = resolveRateChange(history, date);
  const weekdayRate = change ? change.weekdayRate : (employee.weekdayRate ?? employee.dailyRate);
  const weekendRate = change ? change.weekendRate : (employee.weekendRate ?? employee.dailyRate);

  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 || weekday === 6 ? weekendRate : weekdayRate;
}
