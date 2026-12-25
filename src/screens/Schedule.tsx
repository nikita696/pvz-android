import { ChevronLeft, ChevronRight, MessageSquareText, Pencil, Plus, UserPlus, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useWorkspaceData } from '../workspace/Workspace';
import { Balance } from '../components/Balance';
import { CalendarGrid } from '../components/CalendarGrid';
import { EmployeeAvatar } from '../components/EmployeeAvatar';
import { Button, Field, IconButton, SaveButton, Sheet } from '../components/primitives';
import { getDayOffInfo } from '../domain/calendar';
import { dayTitle, monthTitle, moveMonth } from '../ui/format';
import { colors, ui } from '../ui/theme';

type Props = { onPayments: () => void; onAdd: () => void };

export function Schedule({ onPayments, onAdd }: Props) {
  const { date, selectDate, today, payroll: { index }, state, active } = useWorkspaceData();
  const [assigning, setAssigning] = useState(false);
  const { width } = useWindowDimensions();
  const month = date.slice(0, 7);
  const people = state.employees.filter(e => index.onDate.get(date)?.has(e.id));
  const note = index.notes.get(date);
  const off = getDayOffInfo(date);
  const open = useCallback((value: string) => {
    selectDate(value);
    setAssigning(true);
  }, [selectDate]);

  function move(delta: number) {
    const next = moveMonth(month, delta);
    selectDate(next === today.slice(0, 7) ? today : next + '-01');
  }

  return (
    <>
      <View style={[ui.card, styles.calendar, width < 360 && styles.small]}>
        <View style={styles.monthRow}>
          <Text style={[ui.grow, ui.heading, width > 370 && { fontSize: 21 }]}>{monthTitle(month)}</Text>
          <Pressable accessibilityRole="button" testID="today" onPress={() => selectDate(today)}
            style={({ pressed }) => [styles.todayButton, pressed && ui.pressed]}>
            <Text style={styles.todayText}>Сегодня</Text>
          </Pressable>
          <IconButton label="Предыдущий месяц" icon={ChevronLeft} onPress={() => move(-1)} />
          <IconButton label="Следующий месяц" icon={ChevronRight} onPress={() => move(1)} />
        </View>
        <CalendarGrid date={date} today={today} index={index} employees={state.employees} onSelect={open} />
      </View>
      <Pressable
        style={({ pressed }) => [ui.card, styles.dayPanel, pressed && ui.pressed]}
        accessibilityRole="button" testID="edit-selected-day"
        accessibilityHint={active.length ? 'Открыть смены и комментарий' : 'Добавить сотрудника'}
        onPress={active.length ? () => open(date) : onAdd}>
        <View style={[ui.grow, { gap: 7 }]}>
          <Text style={ui.strong} testID="selected-date">{dayTitle(date)}</Text>
          {off?.holiday && <Text style={ui.muted}>{off.label}</Text>}
          {!!people.length && (
            <View style={ui.wrap}>
              {people.map(employee => (
                <View key={employee.id} style={styles.personTag}>
                  <EmployeeAvatar employee={employee} size={26} />
                  <Text style={[ui.body, { flexShrink: 1 }]}>{employee.name}{!employee.active && ' · архив'}</Text>
                </View>
              ))}
            </View>
          )}
          {(!people.length || !active.length) && (
            <Text style={styles.todayText}>{active.length ? 'Назначить смену' : 'Добавить сотрудника'}</Text>
          )}
          {!!note && (
            <View style={ui.row}>
              <MessageSquareText color={colors.amber} size={18} />
              <Text style={[ui.body, ui.grow]}>{note}</Text>
            </View>
          )}
        </View>
        <View style={styles.edit}>
          {people.length ? <Pencil color={colors.green} size={18} /> : <Plus color={colors.green} size={20} />}
        </View>
      </Pressable>
      {!!state.employees.length && <Balance onPress={onPayments} />}
      {assigning && <DaySheet onClose={() => setAssigning(false)} onAdd={onAdd} />}
    </>
  );
}

function DaySheet({ onClose, onAdd }: { onClose: () => void; onAdd: () => void }) {
  const { date, state, active, payroll: { index }, mutate, busy, needsRefresh, clearError } = useWorkspaceData();
  const note = index.notes.get(date) ?? '';
  const [draft, setDraft] = useState(note);
  const [editing, setEditing] = useState(false);
  const off = getDayOffInfo(date);
  const assigned = index.onDate.get(date);
  const archived = state.employees.filter(e => !e.active && assigned?.has(e.id));
  async function saveNote() {
    if (await mutate({ action: 'saveDayNote', date, comment: draft.trim() })) onClose();
  }
  async function toggle(employeeId: string) {
    if (await mutate({ action: 'toggleShift', employeeId, date })) onClose();
  }
  if (editing) {
    return (
      <Sheet title="Комментарий ко дню" onClose={() => setEditing(false)}
        footer={<SaveButton label={note && !draft.trim() ? 'Удалить комментарий' : 'Сохранить'}
          onPress={saveNote} testID="save-day-note" disabled={draft.trim() === note} />}>
        <Field label={dayTitle(date)} value={draft} onChangeText={setDraft} maxLength={160}
          multiline testID="day-note-comment" placeholder="Замена, опоздание, больничный…" />
        <Text style={ui.caption}>{draft.length} из 160</Text>
      </Sheet>
    );
  }
  return (
    <Sheet title={dayTitle(date)} onClose={onClose} closeTestID="close-assignment">
      {off && <Text style={ui.muted}>{off.label}</Text>}
      {active.map(employee => {
        const selected = assigned?.has(employee.id);
        return (
          <Pressable key={employee.id} accessibilityRole="button" accessibilityState={{ selected }}
            disabled={busy || needsRefresh} testID={`assign-employee-${employee.name}`}
            style={({ pressed }) => [styles.person, selected && styles.working, pressed && ui.pressed]}
            onPress={() => toggle(employee.id)}>
            <EmployeeAvatar employee={employee} size={34} />
            <Text style={[ui.strong, ui.grow]}>{employee.name}</Text>
            <Text style={[ui.label, { color: selected ? colors.deep : colors.muted }]}>
              {selected ? 'Снять' : 'Добавить'}
            </Text>
            {selected ? <X size={18} color={colors.deep} /> : <Plus size={18} color={colors.muted} />}
          </Pressable>
        );
      })}
      {archived.map(e => <Text style={ui.muted} key={e.id}>{e.name} · на смене, в архиве</Text>)}
      {!active.length && <Button label="Добавить сотрудника" icon={UserPlus} onPress={onAdd} />}
      <Pressable testID="open-day-note" accessibilityRole="button"
        onPress={() => { clearError(); setEditing(true); }} disabled={busy}
        style={({ pressed }) => [ui.row, { minHeight: 48 }, pressed && ui.pressed]}>
        <MessageSquareText color={colors.green} size={21} />
        <Text style={[ui.body, ui.grow]}>{note || 'Добавить комментарий'}</Text>
        <ChevronRight color={colors.muted} size={18} />
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  calendar: { padding: 7, paddingBottom: 9, gap: 0, marginHorizontal: -4 },
  small: { marginHorizontal: -9, paddingHorizontal: 2 },
  monthRow: { ...ui.row, gap: 0, paddingLeft: 9 },
  todayButton: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 6 },
  todayText: { color: colors.green, fontSize: 14, fontWeight: '600' },
  dayPanel: { ...ui.row, paddingVertical: 11, minHeight: 70 },
  personTag: { ...ui.row, gap: 6, maxWidth: '100%' },
  edit: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.mint,
    alignItems: 'center', justifyContent: 'center' },
  person: { ...ui.row, minHeight: 58, padding: 10, gap: 8, borderRadius: 15, backgroundColor: colors.faint },
  working: { backgroundColor: colors.mint },
});
