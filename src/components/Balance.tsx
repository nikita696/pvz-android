import { ArrowUpRight, Wallet } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useWorkspaceData } from '../workspace/Workspace';
import { formatMoney } from '../domain/calculations';
import { formatDate } from '../ui/format';
import { colors, ui } from '../ui/theme';

export function Balance({ onPress }: { onPress?: () => void }) {
  const { payroll, today } = useWorkspaceData();
  const content = (
    <>
      <View style={styles.pattern} pointerEvents="none">
        <Svg width={170} height={150} viewBox="0 0 170 150">
          {Array.from({ length: 14 }, (_, i) => (
            <Path key={i} d={`M${-20 + i * 9} 162 Q${26 + i * 8} 123 ${48 + i * 8} 66 T${190 + i * 4} ${-10 + i * 6}`}
              stroke="#38AB89" strokeWidth={1.2} opacity={0.52} fill="none" />
          ))}
        </Svg>
      </View>
      <View style={[ui.grow, ui.tight]}>
        <View style={[ui.row, { gap: 7 }]}>
          <Wallet color="#B8EFDC" size={17} />
          <Text style={styles.caption}>К выплате на сегодня</Text>
        </View>
        <Text style={styles.amount} testID="total-due">{formatMoney(payroll.total)}</Text>
        {!onPress && <Text style={styles.caption}>За весь период по {formatDate(today)}</Text>}
        {!onPress && payroll.archived > 0 && (
          <Text style={styles.caption}>Включая архив · {formatMoney(payroll.archived)}</Text>
        )}
      </View>
      {onPress && <View style={styles.arrow}><ArrowUpRight color={colors.paper} size={20} /></View>}
    </>
  );
  return onPress ? (
    <Pressable testID="open-balance" accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.balance, pressed && ui.pressed]}>{content}</Pressable>
  ) : <View style={styles.balance}>{content}</View>;
}

const styles = StyleSheet.create({
  balance: { ...ui.row, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 15,
    backgroundColor: colors.deep, overflow: 'hidden' },
  caption: { fontWeight: '500', color: '#D1F8E9', fontSize: 14, flexShrink: 1 },
  amount: { color: colors.paper, fontWeight: '700', fontSize: 28, letterSpacing: -0.8 },
  arrow: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#11765F', alignItems: 'center', justifyContent: 'center' },
  pattern: { position: 'absolute', right: -10, top: -25 },
});
