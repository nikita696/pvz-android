import { getSql } from './_db';
import { EMPLOYEE_COLOR_PALETTE } from '../src/domain/types';
import { isPaymentKind, isValidIsoDate, isValidPaymentAmount } from '../src/domain/paymentValidation';
import type { Operation } from '../src/domain/offline';

export class Conflict extends Error {}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('BAD_REQUEST');
}

const validRate = (n: unknown) => n === 0 || isValidPaymentAmount(n);
const validColor = (c: unknown) => EMPLOYEE_COLOR_PALETTE.some(color => color === c);
const employee = 'select id from employees where workspace_id=$1 and id=$3';

// Only these static SQL fragments may enter the query. $1 is the authenticated
// workspace, $2 the operation UUID. All values supplied by the client are bound.
function command({ change: c, previous }: Operation) {
  function write(sql: string, values: unknown[], extra = '') {
    return { sql, values, extra };
  }
  check(c && (previous === null || typeof previous === 'string'));
  if ('employeeId' in c) check(typeof c.employeeId === 'string' && c.employeeId);
  switch (c.action) {
    case 'addPayment':
    case 'updatePayment': {
      const kind = c.kind ?? 'payment';
      const note = c.comment?.trim() ?? '';
      check(isValidPaymentAmount(c.amount) && isValidIsoDate(c.paidAt) && isPaymentKind(kind) && note.length <= 80);
      const fields = [c.employeeId, c.amount, c.paidAt, kind, note];
      if (c.action === 'addPayment') {
        return write(`insert into salary_payments(id,workspace_id,employee_id,amount,paid_at,kind,note)
          select $2,$1,id,$4::int,$5::date,$6,$7 from employees where id=$3 and workspace_id=$1`, fields);
      }
      check(c.id && previous);
      return write(`update salary_payments set amount=$4,paid_at=$5,kind=$6,note=$7
        where workspace_id=$1 and employee_id=$3 and id=$8
        and jsonb_build_array(amount,to_char(paid_at,'YYYY-MM-DD'),kind,note)=$9::jsonb`, [...fields,c.id,previous]);
    }
    case 'toggleShift':
      check(isValidIsoDate(c.date));
      // Never toggle blindly. Removing a shift only affects the original row.
      if (previous !== null) return write(`delete from shifts where workspace_id=$1 and employee_id=$3
        and work_date=$4 and id=$5`, [c.employeeId,c.date,previous]);
      return write(`insert into shifts(id,workspace_id,employee_id,work_date)
        select $2,$1,id,$4::date from employees where id=$3 and workspace_id=$1
        on conflict(employee_id,work_date) do nothing`, [c.employeeId,c.date]);
    case 'saveDayNote': {
      check(isValidIsoDate(c.date) && typeof c.comment === 'string' && c.comment.trim().length <= 160);
      const note = c.comment.trim();
      if (!note) return write('delete from day_notes where workspace_id=$1 and work_date=$3 and note=$4', [c.date,previous]);
      if (previous === null) return write(`insert into day_notes(workspace_id,work_date,note)
        values($1,$3,$4) on conflict do nothing`, [c.date,note]);
      return write('update day_notes set note=$4,updated_at=now() where workspace_id=$1 and work_date=$3 and note=$5',
        [c.date,note,previous]);
    }
    case 'updateLocation':
      check(typeof c.name === 'string' && c.name.trim());
      return write('update locations set name=$3 where workspace_id=$1 and name=$4', [c.name.trim(),previous]);
    case 'addEmployee': {
      const wd = c.weekdayRate ?? c.dailyRate;
      const we = c.weekendRate ?? c.dailyRate;
      check(typeof c.name === 'string' && c.name.trim() && validRate(wd) && validRate(we) && validColor(c.color));
      return write(`insert into employees(id,workspace_id,name,daily_rate,weekday_rate,weekend_rate,color)
        values($2,$1,$3,$4,$4,$5,$6)`, [c.name.trim(),wd,we,c.color,crypto.randomUUID()],
        `, baseline as (insert into employee_rate_history(id,workspace_id,employee_id,effective_from,weekday_rate,weekend_rate)
          select $7,$1,$2,date '1970-01-01',$4,$5 from changed)`);
    }
    case 'archiveEmployee':
    case 'restoreArchivedEmployee':
      check(previous === 'true' || previous === 'false');
      return write('update employees set active=$4 where workspace_id=$1 and id=$3 and active=$5',
        [c.employeeId,c.action === 'restoreArchivedEmployee',previous]);
    case 'updateEmployeeColor':
      check(validColor(c.color));
      return write('update employees set color=$4 where workspace_id=$1 and id=$3 and color=$5', [c.employeeId,c.color,previous]);
    case 'updateEmployeeRates': {
      check(validRate(c.weekdayRate) && validRate(c.weekendRate) && isValidIsoDate(c.effectiveFrom));
      const fields = [c.employeeId,c.effectiveFrom,c.weekdayRate,c.weekendRate];
      const cache = `, refreshed as (update employees set weekday_rate=$5,weekend_rate=$6,daily_rate=$5
        where workspace_id=$1 and id=$3 and exists(select 1 from changed)
          and $4::date <= current_date and not exists (
            select 1 from employee_rate_history where workspace_id=$1 and employee_id=$3
              and effective_from > $4::date and effective_from <= current_date))`;
      if (previous === null) return write(`insert into employee_rate_history(id,workspace_id,employee_id,effective_from,weekday_rate,weekend_rate)
        select $2,$1,$3,$4::date,$5::int,$6::int where exists(${employee}) on conflict do nothing`, fields,cache);
      return write(`update employee_rate_history set weekday_rate=$5,weekend_rate=$6
        where workspace_id=$1 and employee_id=$3 and effective_from=$4 and jsonb_build_array(weekday_rate,weekend_rate)=$7::jsonb`,
        [...fields,previous],cache);
    }
    case 'setOpeningBalance':
    case 'clearOpeningBalance': {
      const matches = "jsonb_build_array(to_char(as_of,'YYYY-MM-DD'),amount,comment)";
      if (c.action === 'clearOpeningBalance') return write(`delete from openings where workspace_id=$1 and employee_id=$3
        and ${matches}=$4::jsonb`, [c.employeeId,previous]);
      const comment = c.comment?.trim() ?? '';
      check(isValidIsoDate(c.asOf) && Number.isInteger(c.amount) && Math.abs(c.amount) <= 100_000_000 && comment.length <= 80);
      const fields = [c.employeeId,c.asOf,c.amount,comment];
      if (previous === null) return write(`insert into openings(workspace_id,employee_id,as_of,amount,comment)
        select $1,$3,$4::date,$5::numeric,$6 where exists(${employee}) on conflict do nothing`, fields);
      return write(`update openings set as_of=$4,amount=$5,comment=$6 where workspace_id=$1
        and employee_id=$3 and ${matches}=$7::jsonb`, [...fields,previous]);
    }
    default: throw new Error('BAD_REQUEST');
  }
}

// One PostgreSQL statement: a change and its receipt commit together.
// The unique receipt also prevents a late retry from recreating a deleted row.
export async function synchronize(workspaceId: string, op: Operation) {
  check(typeof op.id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(op.id));
  const sql = getSql();
  const commandSql = command(op);
  try {
    const rows = await sql.query(`with changed as (${commandSql.sql} returning 1) ${commandSql.extra}
      insert into workspace_receipts(workspace_id,operation_id)
      select $1,$2 from changed limit 1 returning operation_id`, [workspaceId,op.id,...commandSql.values]);
    if (rows.length) return;
  } catch (error) {
    if ((error as {code?: string}).code !== '23505') throw error;
  }
  const receipt = await sql`select 1 from workspace_receipts where workspace_id=${workspaceId} and operation_id=${op.id}`;
  if (!receipt.length) throw new Conflict();
}
