import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatMoney } from '../domain/calculations';
import type { Employee, SalaryPayment } from '../domain/types';
import { colors, ui } from '../ui/theme';
import type { Mutate } from './useWorkspace';

interface Notice {
  token: string;
  kind: 'payment' | 'employee';
  label: string;
  restored: boolean;
  expires: number;
}

export function useUndo(mutate: Mutate) {
  const [notices, setNotices] = useState<Notice[]>([]);

  async function remove(item: Employee | SalaryPayment) {
    const random = () => Math.random().toString(36).slice(2, 12);
    const token = `undo-${Date.now()}-${random()}-${random()}`;
    const payment = 'amount' in item;
    const ok = await mutate(payment
      ? { action: 'deletePayment', id: item.id, employeeId: item.employeeId, undoToken: token }
      : { action: 'deleteEmployee', employeeId: item.id, undoToken: token });
    if (ok) {
      setNotices(current => [...current, {
        token, kind: payment ? 'payment' : 'employee',
        label: payment ? `Запись на ${formatMoney(item.amount)}` : item.name,
        restored: false, expires: Date.now() + 30_000,
      }]);
    }
    return ok;
  }

  async function undo(notice: Notice) {
    if (notice.restored || Date.now() >= notice.expires) return;
    const ok = await mutate({
      action: notice.kind === 'payment' ? 'restoreDeletedPayment' : 'restoreDeletedEmployee',
      undoToken: notice.token,
    });
    if (ok) setNotices(current => current.map(n => n !== notice
      ? n : { ...notice, restored: true, expires: Date.now() + 3500 }));
  }

  const dismiss = useCallback((notice: Notice) => {
    setNotices(current => current.filter(item => item !== notice));
  }, []);

  return { notices, remove, undo, dismiss, reset: () => setNotices([]) };
}

export function UndoBar({ notice, undo, dismiss, disabled }: {
  notice: Notice; undo: (item: Notice) => void; dismiss: (item: Notice) => void; disabled: boolean;
}) {
  const [seconds, setSeconds] = useState(30);
  useEffect(() => {
    const tick = () => {
      const remaining = Math.ceil((notice.expires - Date.now()) / 1000);
      if (remaining <= 0) dismiss(notice);
      else setSeconds(remaining);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [notice, dismiss]);

  const payment = notice.kind === 'payment';
  const status = notice.restored
    ? (payment ? 'возвращена' : 'возвращён')
    : `${payment ? 'удалена' : 'удалён'} · ${seconds} с`;
  return (
    <View testID={`${notice.kind}-undo-banner`} style={[ui.row, { backgroundColor: colors.ink, paddingHorizontal: 14, minHeight: 52 }]}>
      <Text style={[ui.grow, ui.label, { color: colors.paper }]} numberOfLines={2}>{notice.label} {status}</Text>
      {!notice.restored && (
        <Pressable accessibilityRole="button" onPress={() => undo(notice)} disabled={disabled}
          style={{ minHeight: 46, justifyContent: 'center' }} testID={`undo-delete-${notice.kind}`}>
          <Text style={[ui.label, { color: '#8DF2CA' }]}>Отменить</Text>
        </Pressable>
      )}
    </View>
  );
}
