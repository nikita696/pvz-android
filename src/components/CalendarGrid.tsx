import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { chunkWeeks, getCalendarDays, getDayOffInfo } from '../domain/calendar';
import type { Payroll } from '../domain/calculations';
import type { Employee } from '../domain/types';
import { dayTitle } from '../ui/format';
import { colors, ui } from '../ui/theme';
import { EmployeeAvatar } from './EmployeeAvatar';

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export const CalendarGrid = memo(function CalendarGrid({ date, today, index, employees, onSelect }: {
  date: string; today: string; index: Payroll['index']; employees: Employee[];
  onSelect: (date: string) => void;
}) {
  const month = date.slice(0, 7);
  const weeks = useMemo(() => chunkWeeks(getCalendarDays(month)), [month]);
  const [hover, setHover] = useState<string | null>(null);
  const { height, width } = useWindowDimensions();
  const cellHeight = height < 680 || weeks.length > 5 ? 50 : width >= 600 ? 72 : 57;
  return (
    <View testID="calendar-grid">
      <View style={styles.week}>
        {weekdays.map((day, i) => (
          <Text key={day} style={[styles.weekday, i > 4 && styles.weekend]}>{day}</Text>
        ))}
      </View>
      {weeks.map((week, row) => (
        <View key={row} style={[styles.week, styles.line, { zIndex: weeks.length - row }]}>
          {week.map((day, i) => {
            if (day === null) return <View key={i} style={ui.grow} />;
            const iso = `${month}-${String(day).padStart(2, '0')}`;
            const selected = iso === date;
            const off = getDayOffInfo(iso);
            const note = index.notes.get(iso);
            const ids = index.onDate.get(iso);
            const people = ids ? employees.filter(employee => ids.has(employee.id)) : [];
            const detail = [
              people.length ? 'На смене: ' + people.map(e => e.name).join(', ') : '',
              off?.label, note && 'Комментарий: ' + note,
            ].filter(Boolean).join('\n');
            return (
              <Pressable key={iso} accessibilityRole="button" accessibilityState={{ selected }}
                accessibilityLabel={[dayTitle(iso), iso === today && 'Сегодня', detail].filter(Boolean).join('. ')}
                testID={`day-${day}`} onPress={() => { setHover(null); onSelect(iso); }}
                onHoverIn={() => setHover(iso)} onHoverOut={() => setHover(null)}
                style={({ pressed }) => [
                  styles.cell, { minHeight: cellHeight }, selected && styles.selected,
                  (pressed || hover === iso) && !selected && styles.hover, hover === iso && { zIndex: 2 },
                ]}>
                <View style={[styles.number, today === iso && styles.today]}>
                  <Text maxFontSizeMultiplier={1.15} style={[
                    styles.day, off && styles.weekend, selected && styles.selectedText,
                    iso === today && styles.white,
                  ]}>{day}</Text>
                </View>
                {note ? <View testID={`day-note-${day}`} style={styles.marker} /> : null}
                {people.length > 0 && (
                  <View testID={`day-employees-${day}`} style={styles.avatars}>
                    {people.slice(0, people.length > 2 ? 1 : 2).map(employee => (
                      <EmployeeAvatar key={employee.id} employee={employee} size={17} />
                    ))}
                    {people.length > 2 && <Text allowFontScaling={false} style={styles.more}>+{people.length - 1}</Text>}
                  </View>
                )}
                {hover === iso && detail ? (
                  <View pointerEvents="none" testID={`day-tooltip-${day}`} style={[
                    styles.tooltip, i < 2 ? { left: 0 } : i > 4 ? { right: 0 } : { left: '50%', marginLeft: -90 },
                  ]}>
                    <Text style={[ui.caption, styles.white]} numberOfLines={5}>{detail}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  week: { flexDirection: 'row' },
  line: { borderTopWidth: 1, borderColor: colors.faint },
  weekday: { ...ui.caption, flex: 1, textAlign: 'center', paddingVertical: 7, fontWeight: '600' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 3, paddingBottom: 3, gap: 2, borderRadius: 12 },
  number: { height: 25, minWidth: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  day: { fontWeight: '600', color: colors.ink, fontSize: 15, includeFontPadding: false },
  weekend: { color: colors.coral },
  selected: { backgroundColor: colors.mint },
  selectedText: { color: colors.deep, fontWeight: '700' },
  today: { backgroundColor: colors.green },
  white: { color: colors.paper },
  hover: { backgroundColor: colors.faint },
  marker: { position: 'absolute', width: 6, height: 6, right: 3, top: 4, backgroundColor: '#F59D25', borderRadius: 3 },
  avatars: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  more: { color: colors.ink, fontSize: 10, fontWeight: '600' },
  tooltip: { position: 'absolute', top: '95%', backgroundColor: colors.ink, width: 180, padding: 10, borderRadius: 12 },
});
