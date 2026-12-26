import { StatusBar } from 'expo-status-bar';
import { CalendarDays, Pencil, RefreshCw, Settings, Store, Users, Wallet } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WorkspaceContext } from './workspace/Workspace';
import { UndoBar, useUndo } from './workspace/undo';
import { useToday, useWorkspace } from './workspace/useWorkspace';
import { LocationEditor, SettingsDialog } from './components/SettingsDialog';
import { Button, IconButton, Notice } from './components/primitives';
import { calculatePayroll } from './domain/calculations';
import type { AppState } from './domain/types';
import { Connect } from './screens/Connect';
import { Payments } from './screens/Payments';
import { Schedule } from './screens/Schedule';
import { Team } from './screens/Team';
import { colors, ui } from './ui/theme';

const tabs = [
  { id: 'schedule', label: 'График', icon: CalendarDays },
  { id: 'payments', label: 'Выплаты', icon: Wallet },
  { id: 'team', label: 'Команда', icon: Users },
] as const;
type Tab = typeof tabs[number]['id'];
type Connection = ReturnType<typeof useWorkspace>;

export default function AppRoot() {
  const connection = useWorkspace();
  const { session, busy, refresh, error } = connection;
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      {session.status === 'ready' ? (
        <Workspace state={session.state} connection={connection} />
      ) : session.status === 'invite' ? (
        <Connect {...connection} />
      ) : (
        <View style={styles.center}>
          {session.status === 'loading' || busy ? (
            <ActivityIndicator size="large" accessibilityLabel="Загрузка" color={colors.green} />
          ) : (
            <>
              <Text style={ui.heading}>Не удалось загрузить ПВЗ</Text>
              <Notice text={error} />
              <Button icon={RefreshCw} label="Повторить" testID="retry-load" onPress={refresh} />
            </>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

function Workspace({ state, connection }: { state: AppState; connection: Connection }) {
  const { busy, mutate, error, clearError, needsRefresh } = connection;
  const today = useToday();
  const [date, selectDate] = useState(today);
  const [tab, setTab] = useState<Tab>('schedule');
  const [adding, setAdding] = useState(false);
  const [editor, setEditor] = useState<'settings' | 'location' | null>(null);
  const { width } = useWindowDimensions();
  const payroll = useMemo(() => calculatePayroll(state, today), [state, today]);
  const active = useMemo(() => state.employees.filter(e => e.active), [state.employees]);
  const undo = useUndo(mutate);

  function navigate(next: Tab, add = false) {
    clearError();
    setAdding(add);
    setTab(next);
  }

  useEffect(() => {
    if (tab === 'schedule') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab('schedule');
      return true;
    });
    return () => listener.remove();
  }, [tab]);

  const add = () => navigate('team', true);
  const close = () => setEditor(null);

  return (
    <WorkspaceContext.Provider value={{
      state, today, date, selectDate, payroll, active, busy, error, clearError, needsRefresh,
      remove: undo.remove,
      mutate: async action => {
        const ok = await mutate(action);
        if (ok && action.action === 'importState') undo.reset();
        return ok;
      },
    }}>
      <View style={styles.shell}>
        <Header name={state.location.name} connection={connection}
          onOpen={next => { clearError(); setEditor(next); }} />
        {connection.conflict && <SyncConflict connection={connection} />}
        {!!connection.notice && <View accessibilityLiveRegion="polite" testID="synced">
          <Notice tone="success" text={connection.notice} />
        </View>}
        {!!error && !editor && <Notice text={error} />}
        <ScrollView key={tab} style={ui.grow} contentContainerStyle={[styles.page, width < 360 && styles.narrow]}
          keyboardShouldPersistTaps="handled">
          {tab === 'schedule' && <Schedule onPayments={() => navigate('payments')} onAdd={add} />}
          {tab === 'payments' && <Payments onAdd={add} />}
          {tab === 'team' && <Team startAdding={adding} />}
        </ScrollView>
        {undo.notices.length > 0 && (
          <ScrollView style={{ maxHeight: 110, flexGrow: 0 }}>
            {undo.notices.map(notice => (
              <UndoBar key={notice.token} notice={notice} undo={undo.undo} dismiss={undo.dismiss}
                disabled={busy || needsRefresh} />
            ))}
          </ScrollView>
        )}
        <View accessibilityRole="tablist" style={styles.tabs}>
          {tabs.map(({ id, icon: Icon, label }) => {
            const selected = tab === id;
            const color = selected ? colors.green : colors.muted;
            return (
              <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected }} testID={`tab-${id}`}
                onPress={() => navigate(id)} style={({ pressed }) => [styles.tab, pressed && ui.pressed]}>
                <View style={[styles.tabIcon, selected && styles.activeIcon]}>
                  <Icon size={21} strokeWidth={selected ? 2.4 : 1.8} color={color} />
                </View>
                <Text style={[ui.caption, { color, fontWeight: selected ? '700' : '500' }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {editor === 'settings' && <SettingsDialog onClose={close} />}
        {editor === 'location' && <LocationEditor onClose={close} />}
      </View>
    </WorkspaceContext.Provider>
  );
}

function SyncConflict({ connection }: { connection: Connection }) {
  const [confirm, setConfirm] = useState(false);
  if (connection.session.status !== 'ready') return null;
  const change = connection.session.pending[0]?.change;
  if (!change) return null;
  const detail = 'paidAt' in change ? change.paidAt + ' · ' + change.amount + ' ₽'
    : 'date' in change ? change.date : 'name' in change ? change.name : 'Данные сотрудника';
  return (
    <View style={styles.cached}>
      <Text style={ui.label}>{confirm ? 'Удалить это локальное изменение?' : 'Конфликт с сервером'} · {detail}</Text>
      <View style={ui.row}>
        <Pressable accessibilityRole="button" disabled={connection.busy} style={{ paddingVertical: 12 }}
          onPress={() => confirm ? connection.discardConflict() : setConfirm(true)}>
          <Text style={{ color: colors.danger }}>{confirm ? 'Да, оставить серверную версию' : 'Оставить версию сервера'}</Text>
        </Pressable>
        {confirm && <Pressable accessibilityRole="button" onPress={() => setConfirm(false)}><Text>Назад</Text></Pressable>}
      </View>
    </View>
  );
}

function Header({ name, connection, onOpen }: {
  name: string; connection: Connection; onOpen: (editor: 'location' | 'settings') => void;
}) {
  const { offline, busy, refresh, needsRefresh } = connection;
  const label = connection.pending ? (busy ? 'Отправляем…' : 'На устройстве · Не отправлено ' + connection.pending)
    : connection.cached ? 'Локальная копия' : offline ? 'Нет сети' : busy ? 'Синхронизация…' : needsRefresh ? 'Обновите данные' : 'Синхронизировано';
  const dot = offline || connection.pending || connection.cached ? colors.amber : needsRefresh ? colors.danger : colors.green;
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Изменить название ПВЗ · ${name}`}
        style={({ pressed }) => [ui.row, ui.grow, pressed && ui.pressed]}
        testID="open-location-editor" onPress={() => onOpen('location')}>
        <View style={styles.store}><Store size={22} color={colors.paper} /></View>
        <View style={[ui.grow, ui.tight]}>
          <View style={styles.inline}>
            <Text style={[ui.strong, { flexShrink: 1 }]} numberOfLines={1}>{name}</Text>
            <Pencil color={colors.muted} size={12} />
          </View>
          <View testID="sync-status" style={styles.inline} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: dot }]} />
            <Text style={[ui.caption, { flexShrink: 1 }]}>{label}</Text>
          </View>
        </View>
      </Pressable>
      {busy ? <ActivityIndicator style={{ width: 44 }} color={colors.green} /> :
        <IconButton label="Обновить данные" icon={RefreshCw} onPress={refresh} testID="refresh" />}
      <IconButton label="Настройки" icon={Settings} onPress={() => onOpen('settings')} testID="open-settings" />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  shell: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: colors.canvas },
  center: { ...ui.grow, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  header: { ...ui.row, paddingLeft: 15, paddingRight: 7, paddingVertical: 9, gap: 0,
    backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.line },
  inline: { ...ui.row, gap: 6 },
  dot: { height: 7, width: 7, borderRadius: 4 },
  store: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.green,
    alignItems: 'center', justifyContent: 'center' },
  page: { padding: 14, gap: 12, paddingBottom: 22 },
  cached: { paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#FFF3D8' },
  narrow: { paddingHorizontal: 12, paddingTop: 8, gap: 9 },
  tabs: { flexDirection: 'row', backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.line },
  tab: { flex: 1, gap: 3, alignItems: 'center', paddingVertical: 7 },
  tabIcon: { width: 60, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  activeIcon: { backgroundColor: colors.mint },
});
