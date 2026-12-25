import { StyleSheet } from 'react-native';

export const colors = {
  canvas: '#F2F6F5',
  paper: '#FFFFFF',
  ink: '#122F2B',
  muted: '#596F6D',
  faint: '#EEF4F2',
  line: '#DFE9E6',
  green: '#007A60',
  deep: '#005B49',
  mint: '#DDF6EB',
  coral: '#BE4A3F',
  danger: '#AB3042',
  blush: '#FDEDEF',
  amber: '#945B0B',
  sand: '#FFF4DC',
};

export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  stack: { gap: 12 },
  tight: { gap: 4 },
  title: { color: colors.ink, fontWeight: '700', fontSize: 24, letterSpacing: -0.7 },
  heading: { color: colors.ink, fontWeight: '700', fontSize: 18, letterSpacing: -0.35 },
  strong: { color: colors.ink, fontWeight: '600', fontSize: 16 },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  caption: { color: colors.muted, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  label: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  card: {
    backgroundColor: colors.paper, borderRadius: 20, padding: 16, gap: 12,
    borderWidth: 1, borderColor: colors.line,
  },
  inset: { backgroundColor: colors.faint, borderRadius: 14, padding: 12, gap: 8 },
  divider: { height: 1, backgroundColor: colors.line },
  pressed: { opacity: 0.68 },
  disabled: { opacity: 0.48 },
});
