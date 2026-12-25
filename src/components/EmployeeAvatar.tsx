import { Text, View } from 'react-native';
import type { Employee } from '../domain/types';
import { colors } from '../ui/theme';

export function EmployeeAvatar({ employee, size = 38 }: { employee: Employee; size?: number }) {
  const { name, color, active } = employee;
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : colors.green;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const light = r * .299 + g * .587 + b * .114 > 150;
  const tiny = size < 24;
  return (
    <View accessibilityLabel={`Сотрудник ${name}`} style={{
      width: size, height: size, borderRadius: tiny ? 6 : size / 2,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: active ? (light ? hex : hex + '21') : colors.faint,
    }}>
      <Text allowFontScaling={false} style={{
        fontSize: Math.round(size * (tiny ? .63 : .43)), fontWeight: '700',
        includeFontPadding: false, color: !active ? colors.muted : light ? colors.ink : hex,
      }}>{name.trim().charAt(0).toLocaleUpperCase('ru-RU')}</Text>
    </View>
  );
}
