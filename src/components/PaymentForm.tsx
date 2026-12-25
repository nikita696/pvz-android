import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWorkspaceData } from '../workspace/Workspace';
import { formatMoney } from '../domain/calculations';
import { isValidPaymentAmount } from '../domain/paymentValidation';
import type { Employee, PaymentKind, SalaryPayment } from '../domain/types';
import { formatDate, parseDate } from '../ui/format';
import { colors, ui } from '../ui/theme';
import { EmployeeAvatar } from './EmployeeAvatar';
import { Field, Notice, SaveButton, Sheet } from './primitives';

export function PaymentForm({ payment, employee, onClose, onSaved }: {
  payment?: SalaryPayment;
  employee?: Employee;
  onClose: () => void;
  onSaved: (month: string) => void;
}) {
  const { date, today, active, payroll, mutate, clearError } = useWorkspaceData();
  const [id, setId] = useState(employee?.id ?? '');
  const [kind, setKind] = useState<PaymentKind>(payment?.kind ?? 'payment');
  const [amount, setAmount] = useState(payment ? String(payment.amount) : '');
  const [comment, setComment] = useState(payment?.comment ?? '');
  const [day, setDay] = useState(formatDate(payment?.paidAt ?? date));
  const [error, setError] = useState('');
  const paidAt = parseDate(day);
  const prefix = payment ? 'edit-payment' : 'payment';
  const summary = payroll.rows.find(row => row.employee.id === id)?.salary;

  function resetError() {
    setError('');
    clearError();
  }

  async function submit() {
    if (!id) return setError('Выберите сотрудника.');
    if (!/^\d+$/.test(amount.trim()) || !isValidPaymentAmount(Number(amount))) {
      return setError('Укажите положительную сумму целыми рублями.');
    }
    if (!paidAt) return setError('Укажите существующую дату в формате ДД.ММ.ГГГГ.');
    resetError();
    const fields = { employeeId: id, amount: Number(amount), paidAt, kind, comment: comment.trim() };
    const saved = await mutate(payment
      ? { action: 'updatePayment', id: payment.id, ...fields }
      : { action: 'addPayment', ...fields });
    if (saved) onSaved(paidAt.slice(0, 7));
  }

  return (
    <Sheet title={payment ? 'Изменить запись' : 'Новая запись'} onClose={onClose}
      closeTestID={payment ? 'close-edit-payment' : 'close-payment'}
      footer={<><Notice text={error} />
        <SaveButton label={payment ? 'Сохранить изменения' : kind === 'payment' ? 'Записать выплату' : 'Записать удержание'}
          onPress={submit} testID={`save-${prefix}`} /></>}>
      <View style={styles.switch}>
        {(['payment', 'deduction'] as const).map(type => (
          <Pressable key={type} accessibilityRole="button" accessibilityState={{ selected: type === kind }}
            testID={`${prefix}-kind-${type}`} style={[styles.segment, type === kind && styles.chosen]}
            onPress={() => { setKind(type); resetError(); }}>
            <Text style={[ui.label, { color: type !== kind ? colors.muted : type === 'payment' ? colors.green : colors.danger }]}>
              {type === 'payment' ? 'Выплата' : 'Удержание'}
            </Text>
          </Pressable>
        ))}
      </View>
      {employee ? (
        <View style={ui.row}>
          <EmployeeAvatar employee={employee} />
          <Text style={[ui.strong, ui.grow]}>{employee.name}</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={ui.label}>Сотрудник</Text>
          <View style={ui.wrap}>
            {active.map(person => (
              <Pressable key={person.id} accessibilityRole="button" accessibilityState={{ selected: id === person.id }}
                testID={`payment-employee-${person.name}`} onPress={() => { setId(person.id); resetError(); }}
                style={[styles.person, id === person.id && styles.selected]}>
                <EmployeeAvatar employee={person} size={26} />
                <Text style={[ui.label, { flexShrink: 1 }]}>{person.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {summary && !payment && <Text style={ui.muted}>
        {summary.credit ? `Переплата ${formatMoney(summary.credit)}` : `К выплате ${formatMoney(summary.due)}`}
      </Text>}
      <View style={ui.row}>
        <View style={ui.grow}>
          <Field label="Сумма, ₽" keyboardType="number-pad" placeholder="0" value={amount}
            onChangeText={v => { setAmount(v); resetError(); }} testID={`${prefix}-amount`} />
        </View>
        <View style={{ flex: 1.2 }}>
          <Field label="Дата" placeholder="ДД.ММ.ГГГГ" value={day}
            onChangeText={v => { setDay(v); resetError(); }} testID={`${prefix}-date`} />
        </View>
      </View>
      {paidAt && paidAt > today && <Notice tone="warning" text="Эта запись попадёт в расчёт только с выбранной даты." />}
      <Field label="Комментарий" placeholder="Необязательно" maxLength={80}
        value={comment} onChangeText={setComment} testID={`${prefix}-comment`} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  switch: { ...ui.row, gap: 4, backgroundColor: colors.faint, borderRadius: 15, padding: 4 },
  segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  chosen: { backgroundColor: colors.paper },
  person: {
    ...ui.row, gap: 6, minHeight: 44, paddingHorizontal: 10, borderRadius: 14, maxWidth: '100%',
    borderWidth: 1, borderColor: colors.line,
  },
  selected: { backgroundColor: colors.mint, borderColor: colors.green },
});
