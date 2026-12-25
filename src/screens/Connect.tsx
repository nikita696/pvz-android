import { ArrowRight, Info } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ScheduleArt } from '../components/ScheduleArt';
import { Button, Field, Notice } from '../components/primitives';
import { colors, ui } from '../ui/theme';

export function Connect({ busy, error, connect, clearError }: {
  busy: boolean; error: string; connect: (code: string) => void; clearError: () => void;
}) {
  const [code, setCode] = useState('');
  const { width, height } = useWindowDimensions();
  const wide = width > 800;
  const compact = height < 660;
  const submit = () => connect(code);
  return (
    <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.outer, width < 540 && styles.mobile]}
        keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={[styles.panel, wide && styles.wide, width < 540 && styles.full]}>
          <View style={[styles.hero, wide && ui.grow, compact && { paddingVertical: 8 }]}>
            <ScheduleArt height={wide ? 265 : Math.max(100, Math.min(246, height * .31))} />
          </View>
          <View style={[styles.form, compact && { gap: 16, padding: 20 }, wide && styles.side]}>
            <View style={{ gap: 10 }}>
              <Text accessibilityRole="header" style={styles.title}>Подключите ПВЗ</Text>
              <Text style={styles.intro}>Введите код команды, чтобы открыть общий график смен и выплат.</Text>
            </View>
            <View style={{ gap: 10 }}>
              <Field label="Код команды" placeholder="Введите код" value={code} editable={!busy}
                autoCapitalize="characters" autoCorrect={false} returnKeyType="go" onSubmitEditing={submit}
                onChangeText={value => { clearError(); setCode(value); }} testID="invite-code-input" />
              <View style={[ui.row, { alignItems: 'flex-start', gap: 7 }]}>
                <Info size={16} color={colors.muted} style={{ marginTop: 2 }} />
                <Text style={[ui.muted, ui.grow]}>Код можно получить у руководителя ПВЗ.</Text>
              </View>
              <Notice text={error} />
            </View>
            <Button label="Подключиться" icon={ArrowRight} onPress={submit} busy={busy} testID="claim-invite-code" />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  outer: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: colors.canvas },
  mobile: { padding: 0, backgroundColor: colors.paper },
  panel: { width: '100%', maxWidth: 460, borderRadius: 28, overflow: 'hidden', backgroundColor: colors.paper },
  full: { maxWidth: '100%', borderRadius: 0, flexGrow: 1 },
  wide: { flexDirection: 'row', maxWidth: 880, borderWidth: 1, borderColor: colors.line },
  hero: { alignItems: 'center', justifyContent: 'center', paddingVertical: 24, backgroundColor: '#E0F5EC' },
  form: { padding: 26, paddingTop: 32, gap: 26 },
  side: { width: '51%', paddingVertical: 56, paddingHorizontal: 42 },
  title: { ...ui.title, fontSize: 29, letterSpacing: -1 },
  intro: { fontSize: 16, lineHeight: 23, color: colors.muted },
});
