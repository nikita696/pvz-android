import { X, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, type TextInputProps, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWorkspaceData } from '../workspace/Workspace';
import { colors, ui } from '../ui/theme';

type Action = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
};

export function IconButton({ label, onPress, disabled, testID, icon: Icon, danger }: Action & {
  icon: LucideIcon; danger?: boolean;
}) {
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" testID={testID}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.icon, disabled && ui.disabled, pressed && styles.iconPressed]}>
      <Icon size={21} color={danger ? colors.danger : colors.ink} />
    </Pressable>
  );
}

export function Button({ label, onPress, disabled, testID, icon: Icon, tone = 'primary', busy }: Action & {
  icon?: LucideIcon; tone?: 'primary' | 'danger' | 'secondary' | 'quiet'; busy?: boolean;
}) {
  const ink = tone === 'secondary' || tone === 'quiet' ? colors.deep : colors.paper;
  return (
    <Pressable accessibilityRole="button" testID={testID} disabled={disabled || busy}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      onPress={onPress} style={({ pressed }) => [
        styles.button, styles[tone], disabled && ui.disabled, pressed && ui.pressed,
      ]}>
      {busy ? <ActivityIndicator color={ink} /> : Icon ? <Icon color={ink} size={19} /> : null}
      <Text style={[styles.buttonText, { color: ink }]}>{busy ? 'Сохраняю' : label}</Text>
    </Pressable>
  );
}

export function Field({ label, multiline, ...props }: TextInputProps & { label: string }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 7 }}>
      <Text style={ui.label}>{label}</Text>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor="#738684"
        multiline={multiline} selectionColor={colors.green}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[styles.field, multiline && styles.multiline, focus && styles.focus]} />
    </View>
  );
}

export function Notice({ text, tone = 'error' }: { text: string; tone?: 'error' | 'success' | 'warning' }) {
  if (!text) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.notice, styles[tone]]}>{text}</Text>
  );
}

export function Sheet({ title, children, onClose, closeTestID, footer }: {
  title: string; children: ReactNode; onClose: () => void; closeTestID?: string; footer?: ReactNode;
}) {
  const { busy, error, clearError } = useWorkspaceData();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 600;
  function close() {
    if (busy) return;
    clearError();
    onClose();
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, { paddingTop: insets.top + 8 }, wide && styles.center]}>
        <View accessibilityViewIsModal style={[styles.sheet, wide && styles.round,
          { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={styles.sheetHead}>
            <Text accessibilityRole="header" style={[ui.heading, ui.grow]} numberOfLines={2}>{title}</Text>
            <IconButton label="Закрыть" icon={X} testID={closeTestID ?? 'dialog-close'} onPress={close} disabled={busy} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
            contentContainerStyle={styles.sheetBody}>
            {children}
            {height < 440 && <><Notice text={error} />{footer}</>}
          </ScrollView>
          {height >= 440 && (footer || error) ? (
            <View style={styles.footer}><Notice text={error} />{footer}</View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SaveButton(props: Action & { danger?: boolean }) {
  const { busy, needsRefresh } = useWorkspaceData();
  return <Button {...props} tone={props.danger ? 'danger' : 'primary'} busy={busy}
    disabled={props.disabled || needsRefresh} />;
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={ui.row}>
      <Text style={[ui.muted, ui.grow]}>{label}</Text>
      <Text style={[ui.label, { maxWidth: '60%', textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconPressed: { backgroundColor: colors.faint },
  button: {
    minHeight: 46, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 14,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7,
  },
  buttonText: { fontSize: 15, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  primary: { backgroundColor: colors.green },
  secondary: { backgroundColor: colors.mint },
  quiet: { backgroundColor: colors.faint },
  danger: { backgroundColor: colors.danger },
  field: {
    backgroundColor: colors.paper, color: colors.ink, minHeight: 49, fontSize: 16,
    borderWidth: 1, borderColor: '#C8D6D3', borderRadius: 13, paddingHorizontal: 13, paddingVertical: 11,
    ...Platform.select({ web: { outlineWidth: 0 } }),
  },
  focus: { borderColor: colors.green, backgroundColor: '#F7FFFA' },
  multiline: { minHeight: 98, textAlignVertical: 'top' },
  notice: { fontSize: 14, lineHeight: 19, borderRadius: 12, padding: 12 },
  error: { backgroundColor: colors.blush, color: colors.danger },
  success: { backgroundColor: colors.mint, color: colors.deep },
  warning: { backgroundColor: colors.sand, color: colors.amber },
  backdrop: { flex: 1, backgroundColor: 'rgba(9,33,31,0.45)', justifyContent: 'flex-end', alignItems: 'center' },
  center: { justifyContent: 'center', paddingBottom: 12 },
  sheet: {
    width: '100%', maxWidth: 500, maxHeight: '100%', flexShrink: 1,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.paper,
  },
  round: { borderRadius: 24 },
  sheetHead: { ...ui.row, paddingLeft: 18, paddingRight: 8, paddingTop: 8, paddingBottom: 6 },
  sheetBody: { paddingHorizontal: 18, paddingVertical: 6, gap: 14 },
  footer: { paddingHorizontal: 18, gap: 8, paddingTop: 10 },
});
