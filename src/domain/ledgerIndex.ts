import type { AppState, SalaryPayment, Shift } from './types';

// Build once per server snapshot. Archived colleagues still share a shift.
// Keep source order to preserve the ledger's floating-point summation order.
export function indexLedger(state: AppState) {
  const onDate = new Map<string, Set<string>>();
  const shifts = new Map<string, Shift[]>();
  const payments = new Map<string, SalaryPayment[]>();
  const firstDate = new Map<string, string>();

  for (const shift of state.shifts) {
    const { employeeId, date } = shift;
    let ids = onDate.get(date);
    if (!ids) {
      ids = new Set();
      onDate.set(date, ids);
    }
    if (ids.has(employeeId)) continue;
    ids.add(employeeId);
    append(shifts, employeeId, shift);
    const first = firstDate.get(employeeId);
    if (!first || date < first) firstDate.set(employeeId, date);
  }
  for (const payment of state.payments) append(payments, payment.employeeId, payment);

  return {
    onDate, shifts, payments, firstDate,
    fraction: (date: string) => 1 / (onDate.get(date)?.size || 1),
    notes: new Map(state.dayNotes.map(note => [note.date, note.comment])),
  };
}

function append<T>(groups: Map<string, T[]>, id: string, item: T) {
  const group = groups.get(id);
  if (group) group.push(item);
  else groups.set(id, [item]);
}
