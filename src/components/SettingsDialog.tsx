import { Check, Download, Upload } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWorkspaceData } from '../workspace/Workspace';
import { exportWorkspaceBackup, pickWorkspaceBackup } from '../backupFile';
import type { WorkspaceBackup } from '../domain/backup';
import { EMPLOYEE_COLOR_PALETTE } from '../domain/types';
import { colors, ui } from '../ui/theme';
import { EmployeeAvatar } from './EmployeeAvatar';
import { Button, Field, Notice, SaveButton, Sheet, Stat } from './primitives';

export function LocationEditor({ onClose }: { onClose: () => void }) {
  const { state, mutate } = useWorkspaceData();
  const [name, setName] = useState(state.location.name);

  async function save() {
    if (name.trim() && await mutate({ action: 'updateLocation', name: name.trim() })) onClose();
  }
  return (
    <Sheet title="Название ПВЗ" onClose={onClose}
      footer={<SaveButton label="Сохранить" testID="save-location" disabled={!name.trim()} onPress={save} />}>
      <Field label="Название" testID="location-name" value={name} onChangeText={setName} maxLength={120} />
    </Sheet>
  );
}

const colorNames = ['Фиолетовый', 'Бирюзовый', 'Оранжевый', 'Синий', 'Красный', 'Розовый', 'Зелёный'];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { state, busy, mutate, clearError, needsRefresh } = useWorkspaceData();
  const [pending, setPending] = useState<WorkspaceBackup | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const disabled = busy || exporting || needsRefresh;

  function reset() {
    clearError();
    setError('');
    setMessage('');
  }

  async function download() {
    reset();
    setExporting(true);
    try {
      const file = await exportWorkspaceBackup(state);
      setMessage(`Копия ${file} подготовлена.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить копию.');
    } finally {
      setExporting(false);
    }
  }

  async function chooseFile() {
    reset();
    try {
      setPending(await pickWorkspaceBackup());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось прочитать копию.');
    }
  }

  async function restore() {
    if (pending && await mutate({ action: 'importState', state: pending.state })) {
      setPending(null);
      setMessage('Резервная копия восстановлена. Предыдущее состояние сохранено в Neon.');
    }
  }

  if (pending) {
    const next = pending.state;
    return (
      <Sheet title="Восстановить копию?" onClose={() => setPending(null)}
        footer={<SaveButton danger label="Заменить данные" testID="confirm-import-backup" onPress={restore} />}>
        <Notice tone="warning" text={`Все данные пункта «${state.location.name}» будут заменены для всей команды. Сервер сохранит предыдущую версию.`} />
        <View style={ui.inset}>
          <Text style={ui.strong}>{next.location.name}</Text>
          <Text style={ui.muted}>{new Date(pending.exportedAt).toLocaleString('ru-RU')}</Text>
          <Stat label="Сотрудники" value={String(next.employees.length)} />
          <Stat label="Смены" value={String(next.shifts.length)} />
          <Stat label="Выплаты и удержания" value={String(next.payments.length)} />
          <Stat label="Комментарии" value={String(next.dayNotes.length)} />
          <Stat label="Начальные сальдо" value={String(next.openings?.length ?? 0)} />
        </View>
      </Sheet>
    );
  }
  return (
    <Sheet title="Настройки" onClose={onClose}>
      <Text style={ui.strong}>Резервная копия</Text>
      <Button label="Скачать копию" icon={Download} tone="secondary" disabled={disabled} onPress={download} testID="export-backup" />
      <Button label="Восстановить из файла" icon={Upload} tone="quiet" disabled={disabled} onPress={chooseFile} testID="import-backup" />
      {!!error && <Notice text={error} />}
      {!!message && <Notice tone="success" text={message} />}
      {!!state.employees.length && (
        <>
          <View style={ui.divider} />
          <Text style={ui.strong}>Цвета сотрудников</Text>
        </>
      )}
      {state.employees.map(employee => (
        <View key={employee.id} style={ui.tight}>
          <View style={ui.row}>
            <EmployeeAvatar employee={employee} size={30} />
            <Text style={[ui.body, ui.grow]}>{employee.name}{!employee.active && ' · архив'}</Text>
          </View>
          <View style={styles.palette}>
            {EMPLOYEE_COLOR_PALETTE.map((color, index) => {
              const selected = employee.color.toLowerCase() === color;
              return (
                <Pressable key={color} accessibilityRole="button" accessibilityState={{ selected }}
                  accessibilityLabel={`${colorNames[index]} · ${employee.name}`}
                  testID={`employee-color-${employee.id}-${color}`} disabled={disabled}
                  style={styles.target} onPress={() => {
                    reset();
                    if (!selected) void mutate({ action: 'updateEmployeeColor', employeeId: employee.id, color });
                  }}>
                  <View style={[styles.sample, { backgroundColor: color }]}>
                    {selected && <Check color={colors.paper} strokeWidth={3} size={18} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  palette: { flexDirection: 'row', justifyContent: 'space-between' },
  target: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sample: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
