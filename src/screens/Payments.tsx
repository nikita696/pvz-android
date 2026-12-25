import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWorkspaceData } from '../workspace/Workspace';
import { Balance } from '../components/Balance';
import { EmployeeAvatar } from '../components/EmployeeAvatar';
import { PaymentForm } from '../components/PaymentForm';
import { Button, IconButton, SaveButton, Sheet, Stat } from '../components/primitives';
import { formatMoney, type Payroll } from '../domain/calculations';
import type { SalaryPayment } from '../domain/types';
import { formatDate, monthTitle, shifts } from '../ui/format';
import { colors, ui } from '../ui/theme';

type Row = Payroll['rows'][number];

export function Payments({ onAdd }: { onAdd: () => void }) {
  const { payroll, active, clearError } = useWorkspaceData();
  const [adding, setAdding] = useState(false);
  const [historyId, setHistoryId] = useState('');
  const history = payroll.rows.find(row => row.employee.id === historyId);

  return (
    <>
      <View style={ui.row}>
        <Text style={[ui.title, ui.grow]}>Выплаты</Text>
        {!!active.length && <Button label="Записать" icon={Plus} testID="open-payment"
          onPress={() => { clearError(); setAdding(true); }} />}
      </View>
      <Balance />
      {!payroll.rows.length && (
        <View style={ui.card}>
          <Text style={ui.muted}>Начисления появятся после первой смены.</Text>
          <Button tone="secondary" label="Добавить сотрудника" onPress={onAdd} />
        </View>
      )}
      {[true, false].map(isActive => {
        const items = payroll.rows.filter(row => row.employee.active === isActive);
        return items.length ? (
          <View key={String(isActive)} style={ui.stack}>
            {!isActive && <Text style={ui.heading}>Архив</Text>}
            {items.map(row => (
              <SalaryCard key={row.employee.id} row={row}
                onOpen={() => { clearError(); setHistoryId(row.employee.id); }} />
            ))}
          </View>
        ) : null;
      })}
      {adding && <PaymentForm onClose={() => setAdding(false)} onSaved={() => setAdding(false)} />}
      {history && <History row={history} onClose={() => setHistoryId('')} />}
    </>
  );
}

function SalaryCard({ row: { employee, salary }, onOpen }: { row: Row; onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" testID={`open-payment-history-${employee.name}`}
      onPress={onOpen} style={({ pressed }) => [ui.card, pressed && ui.pressed]}>
      <View style={ui.row}>
        <EmployeeAvatar employee={employee} />
        <View style={[ui.grow, ui.tight]}>
          <Text style={ui.strong}>{employee.name}</Text>
          <Text style={ui.muted}>{shifts(salary.workedShifts)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', maxWidth: '46%' }}>
          <Text style={ui.caption}>{salary.credit ? 'Переплата' : 'К выплате'}</Text>
          <Text style={[ui.heading, { color: salary.credit ? colors.amber : colors.green }]}>
            {formatMoney(salary.credit || salary.due)}
          </Text>
        </View>
        <ChevronRight size={17} color={colors.muted} />
      </View>
      <View style={ui.divider} />
      <View style={{ gap: 6 }}>
        {!!salary.openingAsOf && <Stat label={`Сальдо на ${formatDate(salary.openingAsOf)}`} value={formatMoney(salary.opening)} />}
        <Stat label="Начислено" value={formatMoney(salary.accrued)} />
        <Stat label="Выплачено" value={formatMoney(salary.paid)} />
        {!!salary.deductions && <Stat label="Удержано" value={formatMoney(salary.deductions)} />}
      </View>
      {salary.rateGap && <Text style={styles.warning}>Проверьте ставки за первые смены</Text>}
      {salary.openingSuspect && <Text style={styles.warning}>Есть записи до первой смены</Text>}
    </Pressable>
  );
}

type Operation = { kind: 'edit' | 'delete'; payment: SalaryPayment } | { kind: 'add' };

function History({ row: { employee, salary }, onClose }: { row: Row; onClose: () => void }) {
  const { payroll, state, remove, clearError, today } = useWorkspaceData();
  const [operation, setOperation] = useState<Operation | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const payments = payroll.index.payments.get(employee.id);
  const opening = state.openings?.find(o => o.employeeId === employee.id);
  const groups = useMemo(() => {
    const result = new Map<string, SalaryPayment[]>();
    for (const item of [...(payments ?? [])].sort((a, b) => b.paidAt.localeCompare(a.paidAt))) {
      const key = item.paidAt.slice(0, 7);
      const group = result.get(key);
      if (group) group.push(item);
      else result.set(key, [item]);
    }
    return Array.from(result.entries());
  }, [payments]);

  const back = () => setOperation(null);
  function open(next: Operation) {
    clearError();
    setOperation(next);
  }
  if (operation?.kind === 'delete') {
    const { payment } = operation;
    return (
      <Sheet title="Удалить запись?" onClose={back} closeTestID="close-delete-payment"
        footer={<SaveButton label="Удалить запись" testID="confirm-delete-payment" danger
          onPress={async () => { if (await remove(payment)) onClose(); }} />}>
        <Text style={ui.strong}>{employee.name}</Text>
        <View style={ui.inset}><PaymentLine item={payment} /></View>
        <Text style={ui.muted}>Сумма к выплате пересчитается. На отмену удаления есть 30 секунд.</Text>
      </Sheet>
    );
  }
  if (operation) {
    return <PaymentForm employee={employee} payment={operation.kind === 'edit' ? operation.payment : undefined}
      onClose={back} onSaved={month => { setExpanded({ ...expanded, [month]: true }); back(); }} />;
  }
  return (
    <Sheet title={`Выплаты · ${employee.name}`} onClose={onClose} closeTestID="close-payment-history"
      footer={<Button label="Добавить запись" icon={Plus} onPress={() => open({ kind: 'add' })} />}>
      {opening && (
        <View style={ui.inset}>
          <Stat label={`Сальдо на ${formatDate(opening.asOf)}`} value={formatMoney(opening.amount)} />
          {!!opening.comment && <Text style={ui.muted}>{opening.comment}</Text>}
          <Text style={ui.muted}>{salary.openingAsOf
            ? `До этой даты не учтены смены (${salary.ignoredBeforeOpening.shifts}) и операции (${salary.ignoredBeforeOpening.payments}).`
            : 'Это сальдо ещё не действует.'}</Text>
        </View>
      )}
      {!groups.length && <Text style={ui.muted}>Выплат и удержаний пока нет.</Text>}
      {groups.map(([month, items], i) => {
        const show = expanded[month] ?? i === 0;
        return (
          <View key={month} style={ui.tight}>
            <Pressable style={styles.month} accessibilityRole="button" accessibilityState={{ expanded: show }}
              onPress={() => setExpanded({ ...expanded, [month]: !show })} testID={`history-month-${month}`}>
              <View style={ui.grow}>
                <Text style={ui.strong}>{monthTitle(month)} г.</Text>
                <Text style={ui.caption}>Записей: {items.length} · {formatMoney(items.reduce((sum, p) => sum + p.amount, 0))}</Text>
              </View>
              {show ? <ChevronDown size={18} color={colors.ink} /> : <ChevronRight size={18} color={colors.ink} />}
            </Pressable>
            {show && items.map(item => (
              <View key={item.id} style={styles.operation}>
                <View style={ui.grow}>
                  <PaymentLine item={item} />
                  {item.paidAt > today && <Text style={styles.warning}>Будущая дата</Text>}
                  {salary.openingAsOf && item.paidAt < salary.openingAsOf && <Text style={ui.caption}>До сальдо</Text>}
                </View>
                <IconButton label="Изменить запись" icon={Pencil} testID={`edit-payment-${item.id}`}
                  onPress={() => open({ kind: 'edit', payment: item })} />
                <IconButton label="Удалить запись" danger icon={Trash2} testID={`delete-payment-${item.id}`}
                  onPress={() => open({ kind: 'delete', payment: item })} />
              </View>
            ))}
          </View>
        );
      })}
    </Sheet>
  );
}

function PaymentLine({ item }: { item: SalaryPayment }) {
  const deduction = item.kind === 'deduction';
  return (
    <View style={ui.tight}>
      <Text style={[ui.strong, deduction && { color: colors.danger }]}>{formatMoney(item.amount)}</Text>
      <View style={ui.wrap}>
        <Text style={ui.caption}>{formatDate(item.paidAt)}</Text>
        <Text style={ui.caption}>{deduction ? 'Удержание' : 'Выплата'}</Text>
      </View>
      {!!item.comment && <Text style={ui.body}>{item.comment}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  warning: { ...ui.muted, color: colors.amber },
  month: { ...ui.row, ...ui.inset, minHeight: 52 },
  operation: { ...ui.row, gap: 0, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
});
