import { isoDateFromLocalDate } from './calculations';
import { EMPLOYEE_COLOR_PALETTE, type ApiAction, type AppState, type Employee } from './types';

export type LocalAction = Exclude<ApiAction, {
  action: 'deletePayment' | 'restoreDeletedPayment' | 'deleteEmployee' | 'restoreDeletedEmployee' | 'importState';
}>;

export interface Operation {
  action: 'sync';
  id: string;
  change: LocalAction;
  previous: string | null;
}

export function canQueue(change: ApiAction): change is LocalAction {
  return !['deletePayment', 'restoreDeletedPayment', 'deleteEmployee', 'restoreDeletedEmployee', 'importState']
    .includes(change.action);
}

// Compare only the field being changed. Other employees' edits can coexist.
export function previousValue(state: AppState, change: LocalAction): string | null {
  const employee = 'employeeId' in change ? state.employees.find(e => e.id === change.employeeId) : undefined;
  switch (change.action) {
    case 'toggleShift':
      return state.shifts.find(s => s.employeeId === change.employeeId && s.date === change.date)?.id ?? null;
    case 'saveDayNote':
      return state.dayNotes.find(note => note.date === change.date)?.comment ?? null;
    case 'updateLocation': return state.location.name;
    case 'updateEmployeeColor': return employee?.color ?? null;
    case 'archiveEmployee':
    case 'restoreArchivedEmployee': return String(employee?.active);
    case 'updatePayment': {
      const p = state.payments.find(p => p.id === change.id && p.employeeId === change.employeeId);
      return p ? JSON.stringify([p.amount, p.paidAt, p.kind, p.comment]) : null;
    }
    case 'updateEmployeeRates': {
      const rate = employee?.rateHistory?.find(r => r.effectiveFrom === change.effectiveFrom);
      return rate ? JSON.stringify([rate.weekdayRate, rate.weekendRate]) : null;
    }
    case 'setOpeningBalance':
    case 'clearOpeningBalance': {
      const opening = state.openings?.find(o => o.employeeId === change.employeeId);
      return opening ? JSON.stringify([opening.asOf, opening.amount, opening.comment]) : null;
    }
    default: return null;
  }
}

export function operation(state: AppState, change: LocalAction, id: string): Operation {
  if (change.action === 'addEmployee' && !change.color) {
    const used = new Set(state.employees.filter(e => e.active).map(e => e.color));
    const color = EMPLOYEE_COLOR_PALETTE.find(c => !used.has(c)) ??
      EMPLOYEE_COLOR_PALETTE[state.employees.length % EMPLOYEE_COLOR_PALETTE.length];
    change = { ...change, color };
  }
  return { action: 'sync', id, change, previous: previousValue(state, change) };
}

export function preview(state: AppState, op: Operation, time = new Date()): AppState {
  const { id, change: c, previous } = op;
  const timestamp = time.toISOString();
  const edit = (employeeId: string, values: Partial<Employee>) => ({
    ...state, employees: state.employees.map(e => e.id === employeeId ? { ...e, ...values } : e),
  });
  switch (c.action) {
    case 'addPayment':
    case 'updatePayment': {
      const payment = {
        id: c.action === 'addPayment' ? id : c.id, employeeId: c.employeeId, amount: c.amount, paidAt: c.paidAt,
        kind: c.kind ?? 'payment', comment: c.comment?.trim() ?? '',
      };
      return { ...state, payments: [...state.payments.filter(p => p.id !== payment.id), payment] };
    }
    case 'toggleShift': {
      const shifts = state.shifts.filter(s => s.employeeId !== c.employeeId || s.date !== c.date);
      if (previous === null) shifts.push({ id, employeeId: c.employeeId, date: c.date });
      return { ...state, shifts };
    }
    case 'saveDayNote': {
      const dayNotes = state.dayNotes.filter(n => n.date !== c.date);
      if (c.comment.trim()) dayNotes.push({ date: c.date, comment: c.comment.trim(), updatedAt: timestamp });
      return { ...state, dayNotes };
    }
    case 'updateLocation': return { ...state, location: { ...state.location, name: c.name.trim() } };
    case 'addEmployee': {
      const weekdayRate = c.weekdayRate ?? c.dailyRate ?? 0;
      const weekendRate = c.weekendRate ?? c.dailyRate ?? 0;
      return { ...state, employees: [...state.employees.filter(e => e.id !== id), {
        id, name: c.name.trim(), weekdayRate, weekendRate, dailyRate: weekdayRate,
        rateHistory: [{ effectiveFrom: '1970-01-01', weekdayRate, weekendRate }],
        color: c.color ?? EMPLOYEE_COLOR_PALETTE[0], active: true, createdAt: timestamp,
      }] };
    }
    case 'updateEmployeeColor': return edit(c.employeeId, { color: c.color });
    case 'archiveEmployee':
    case 'restoreArchivedEmployee': return edit(c.employeeId, { active: c.action === 'restoreArchivedEmployee' });
    case 'updateEmployeeRates': {
      const history = state.employees.find(e => e.id === c.employeeId)?.rateHistory ?? [];
      const { effectiveFrom, weekdayRate, weekendRate } = c;
      const rateHistory = [...history.filter(r => r.effectiveFrom !== effectiveFrom), { effectiveFrom, weekdayRate, weekendRate }]
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      const current = rateHistory.filter(r => r.effectiveFrom <= isoDateFromLocalDate(time)).at(-1);
      return edit(c.employeeId, {
        rateHistory, ...(current && { weekdayRate: current.weekdayRate, weekendRate: current.weekendRate, dailyRate: current.weekdayRate }),
      });
    }
    case 'setOpeningBalance':
    case 'clearOpeningBalance': {
      const openings = (state.openings ?? []).filter(o => o.employeeId !== c.employeeId);
      if (c.action === 'setOpeningBalance') openings.push({
        employeeId: c.employeeId, asOf: c.asOf, amount: c.amount, comment: c.comment?.trim() ?? '', createdAt: timestamp,
      });
      return { ...state, openings };
    }
  }
}
