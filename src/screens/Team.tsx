import { Archive, ArchiveRestore, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWorkspaceData } from '../workspace/Workspace';
import { EmployeeAvatar } from '../components/EmployeeAvatar';
import { Button, Field, IconButton, Notice, SaveButton, Sheet, Stat } from '../components/primitives';
import { formatMoney, shiftStats, sortedRateHistory } from '../domain/calculations';
import type { Employee } from '../domain/types';
import { count, formatDate, monthTitle, parseDate, shifts } from '../ui/format';
import { colors, ui } from '../ui/theme';

type Dialog =
  | { kind: 'add' }
  | { kind: 'rates' | 'delete'; employee: Employee };

export function Team({ startAdding }: { startAdding: boolean }) {
  const { active, state, busy, needsRefresh, mutate, clearError } = useWorkspaceData();
  const archive = state.employees.filter(employee => !employee.active);
  const [dialog, setDialog] = useState<Dialog | null>(startAdding ? { kind: 'add' } : null);
  const [expanded, setExpanded] = useState('');
  const close = () => setDialog(null);

  function open(next: Dialog) {
    clearError();
    setDialog(next);
  }

  return (
    <>
      <View style={ui.row}>
        <Text style={[ui.title, ui.grow]}>Команда</Text>
        <Button label="Добавить" icon={Plus} onPress={() => open({ kind: 'add' })} testID="open-employees" />
      </View>
      {!state.employees.length && (
        <View style={ui.card}>
          <Text style={ui.strong}>Добавьте первого сотрудника</Text>
          <Text style={ui.muted}>Укажите имя и ставки за смену. После этого можно заполнять график.</Text>
        </View>
      )}
      {active.map(employee => {
        const show = expanded === employee.id;
        const { name, weekdayRate, weekendRate, dailyRate } = employee;
        return (
          <View key={employee.id} style={ui.card}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: show }}
              testID={`team-employee-${name}`} style={({ pressed }) => [ui.row, pressed && ui.pressed]}
              onPress={() => setExpanded(show ? '' : employee.id)}>
              <EmployeeAvatar employee={employee} />
              <View style={[ui.grow, ui.tight]}>
                <Text style={ui.strong}>{name}</Text>
                <Text style={ui.muted}>{(weekdayRate ?? dailyRate) === (weekendRate ?? dailyRate)
                  ? `${formatMoney(weekdayRate ?? dailyRate)} за смену`
                  : `Будни ${formatMoney(weekdayRate ?? dailyRate)} · выходные ${formatMoney(weekendRate ?? dailyRate)}`}</Text>
              </View>
              {show ? <ChevronDown color={colors.muted} size={19} /> : <ChevronRight color={colors.muted} size={19} />}
            </Pressable>
            {show && (
              <>
                <Statistics employee={employee} />
                <View style={ui.wrap}>
                  <Button label="Ставки" icon={Pencil} tone="secondary" testID={`edit-employee-rates-${name}`}
                    onPress={() => open({ kind: 'rates', employee })} />
                  <Button label="В архив" icon={Archive} tone="quiet" testID={`archive-employee-${name}`}
                    disabled={busy || needsRefresh}
                    onPress={() => mutate({ action: 'archiveEmployee', employeeId: employee.id })} />
                </View>
              </>
            )}
          </View>
        );
      })}
      {archive.length > 0 && (
        <View style={ui.card} testID="employee-archive-panel">
          <Text style={ui.heading}>Архив · {archive.length}</Text>
          {archive.map(employee => (
            <View key={employee.id} style={styles.archived}>
              <EmployeeAvatar employee={employee} size={32} />
              <Text style={[ui.grow, ui.body]}>{employee.name}</Text>
              <IconButton icon={ArchiveRestore} label={`Вернуть из архива · ${employee.name}`}
                testID={`restore-archived-employee-${employee.name}`} disabled={busy || needsRefresh}
                onPress={() => mutate({ action: 'restoreArchivedEmployee', employeeId: employee.id })} />
              <IconButton icon={Trash2} danger label={`Удалить · ${employee.name}`}
                testID={`delete-archived-employee-${employee.name}`} disabled={busy || needsRefresh}
                onPress={() => open({ kind: 'delete', employee })} />
            </View>
          ))}
        </View>
      )}
      {dialog?.kind === 'delete' ? <DeleteEmployee employee={dialog.employee} onClose={close} />
        : dialog && <EmployeeForm employee={dialog.kind === 'rates' ? dialog.employee : undefined} onClose={close} />}
    </>
  );
}

function Statistics({ employee }: { employee: Employee }) {
  const { payroll: { index }, today, date } = useWorkspaceData();
  const month = date.slice(0, 7);
  const first = index.firstDate.get(employee.id);
  const { total, worked, lifetime } = shiftStats(index, employee.id, month, today);
  return (
    <View style={ui.inset}>
      <Stat label={monthTitle(month)} value={`${count(worked)} из ${count(total)}`} />
      <Stat label="За всё время" value={shifts(lifetime)} />
      <Stat label="Первая смена" value={first ? formatDate(first) : '—'} />
      <Stat label={formatDate(date)} value={index.onDate.get(date)?.has(employee.id) ? 'На смене' : 'Нет смены'} />
    </View>
  );
}

function EmployeeForm({ employee, onClose }: { employee?: Employee; onClose: () => void }) {
  const { today, mutate } = useWorkspaceData();
  const [name, setName] = useState(employee?.name ?? '');
  const [weekday, setWeekday] = useState(String(employee?.weekdayRate ?? employee?.dailyRate ?? 2500));
  const [weekend, setWeekend] = useState(String(employee?.weekendRate ?? employee?.dailyRate ?? 2500));
  const [date, setDate] = useState(formatDate(today));
  const [error, setError] = useState('');
  const history = employee ? sortedRateHistory(employee).reverse() : [];
  const effectiveFrom = parseDate(date);
  const replacing = history.find(change => change.effectiveFrom === effectiveFrom);

  async function save() {
    if (!name.trim() || ![weekday, weekend].every(value => /^\d+$/.test(value.trim()) && Number(value) <= 100_000_000)) {
      setError('Укажите имя и обе ставки целыми рублями от 0 до 100 000 000.');
      return;
    }
    if (!effectiveFrom) {
      setError('Проверьте дату начала действия ставки.');
      return;
    }
    setError('');
    const rates = { weekdayRate: Number(weekday), weekendRate: Number(weekend) };
    const saved = await mutate(employee
      ? { action: 'updateEmployeeRates', employeeId: employee.id, ...rates, effectiveFrom }
      : { action: 'addEmployee', name: name.trim(), ...rates });
    if (saved) onClose();
  }
  return (
    <Sheet title={employee ? `Ставки · ${name}` : 'Новый сотрудник'}
      closeTestID={employee ? 'close-rates' : 'close-employees'} onClose={onClose}
      footer={<><Notice text={error} /><SaveButton testID={employee ? 'save-employee-rates' : 'save-employee'}
        label={employee ? 'Сохранить ставки' : 'Добавить сотрудника'} onPress={save} /></>}>
      {employee ? (
        <Field label="Действуют с" value={date} onChangeText={setDate} placeholder="ДД.ММ.ГГГГ" testID="employee-rate-effective-from" />
      ) : <Field label="Имя" value={name} onChangeText={setName} maxLength={80} testID="employee-name" />}
      <View style={ui.row}>
        <View style={ui.grow}>
          <Field label="Будни, ₽" value={weekday} onChangeText={setWeekday} keyboardType="number-pad" selectTextOnFocus
            testID={employee ? 'edit-employee-weekday-rate' : 'employee-rate'} />
        </View>
        <View style={ui.grow}>
          <Field label="Выходные, ₽" value={weekend} onChangeText={setWeekend} keyboardType="number-pad" selectTextOnFocus
            testID={employee ? 'edit-employee-weekend-rate' : 'employee-weekend-rate'} />
        </View>
      </View>
      {!employee && <Text style={ui.muted}>Для владельца ПВЗ можно указать 0 ₽.</Text>}
      {employee && (
        <>
          {replacing ? <Notice tone="warning" text="Запись за эту дату будет заменена. Начисления пересчитаются." />
            : <Text style={ui.muted}>Ставки применятся с указанной даты до следующего изменения.</Text>}
          {!!history.length && (
            <View style={ui.inset}>
              <Text style={ui.label}>История ставок · будни / выходные</Text>
              {history.map((change, i) => (
                <Stat key={i} label={formatDate(change.effectiveFrom)}
                  value={`${formatMoney(change.weekdayRate)} / ${formatMoney(change.weekendRate)}`} />
              ))}
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

function DeleteEmployee({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const { payroll: { index }, state, remove } = useWorkspaceData();
  const [confirmation, setConfirmation] = useState('');
  const matches = confirmation.trim().toLowerCase() === employee.name.trim().toLowerCase();
  async function confirm() {
    if (matches && !employee.active && await remove(employee)) onClose();
  }
  return (
    <Sheet title="Удалить сотрудника?" onClose={onClose}
      footer={<SaveButton danger label="Удалить вместе с данными" testID="confirm-delete-employee"
        disabled={!matches} onPress={confirm} />}>
      <Notice tone="warning" text="История ставок, смены и выплаты будут удалены. Суммы за общие смены изменятся. На отмену есть 30 секунд." />
      <View style={ui.inset}>
        <Text style={ui.body}>Смен: {index.shifts.get(employee.id)?.length ?? 0}</Text>
        <Text style={ui.body}>Выплат и удержаний: {index.payments.get(employee.id)?.length ?? 0}</Text>
        {state.openings?.some(o => o.employeeId === employee.id) && <Text style={ui.body}>Начальное сальдо тоже удалится.</Text>}
      </View>
      <Field label={`Введите имя «${employee.name}»`} value={confirmation} onChangeText={setConfirmation}
        testID="delete-employee-confirmation" autoCorrect={false} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  archived: { ...ui.row, gap: 6, marginRight: -6 },
});
