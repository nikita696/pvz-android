import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

// The same vector illustration renders on Hermes and the web, including offline.
export function ScheduleArt({ height }: { height: number }) {
  return (
    <Svg width="100%" height={height} viewBox="0 0 360 220" accessible={false}>
      <Defs>
        <LinearGradient id="top" x1="0" y1="0" x2="1" y2="1">
          <Stop stopColor="#27BD90" /><Stop offset="1" stopColor="#008164" />
        </LinearGradient>
        <LinearGradient id="box" x1="0" y1="0" x2="0.9" y2="1">
          <Stop stopColor="#FFCD77" /><Stop offset="1" stopColor="#F6A348" />
        </LinearGradient>
      </Defs>
      <Ellipse cx="181" cy="188" rx="135" ry="13" fill="#B7E4D3" />
      <Path d="M29 114C2 77 74 80 62 52S98 15 140 37M223 65C277 26 352 63 325 126"
        fill="none" stroke="#72C7AD" strokeWidth="2.5" strokeDasharray="4 7" strokeLinecap="round" />
      <G transform="rotate(-6 167 112)">
        <Rect x="80" y="43" width="176" height="141" rx="20" fill="#056751" />
        <Rect x="74" y="38" width="176" height="141" rx="20" fill="#9CD5C4" />
        <Rect x="74" y="34" width="176" height="139" rx="20" fill="#FFFFFF" />
        <Path d="M74 77V54Q74 34 94 34H230Q250 34 250 54V77Z" fill="url(#top)" />
        {[113, 208].map(x => (
          <G key={x}>
            <Circle cx={x} cy="55" r="10" fill="#02654D" />
            <Rect x={x - 6} y="20" width="12" height="39" rx="6" fill="#103F3C" />
            <Rect x={x - 4} y="22" width="4" height="30" rx="2" fill="#50887D" />
          </G>
        ))}
        {[0, 1, 2].map(row => [0, 1, 2, 3].map(col => (
          <Rect key={col} x={94 + col * 36} y={91 + row * 25} width="24" height="14" rx="5"
            fill={row === 0 && col === 3 ? '#FFE3A9' : '#DBF0EA'} />
        )))}
        <Rect x="126" y="109" width="32" height="28" rx="8" fill="#0DAA7C" />
        <Path d="M135 123l5 5 10-11" stroke="white" strokeWidth="3.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </G>
      <Path d="M76 181Q25 166 27 128Q58 125 76 181" fill="#4FC599" />
      <Path d="M80 184Q50 124 69 107Q96 128 80 184" fill="#148566" />
      <Path d="M80 185Q44 161 26 172Q28 189 80 185" fill="#30AB84" />
      <Path d="M205 128L258 106L311 127L311 179L260 201L205 181Z" fill="#E18A36" />
      <Path d="M205 128L258 106L311 127L260 150Z" fill="#FFDB8E" />
      <Path d="M205 128L260 150V201L205 181Z" fill="url(#box)" />
      <Path d="M225 120L244 112L295 134V155L279 162V141Z" fill="#FFF0C1" />
      <Path d="M279 141L295 134V155L279 162Z" fill="#FFCA7C" />
      <Path d="M215 165L238 174V184L215 175Z" fill="white" />
      <Path d="M297 86S278 66 278 55A19 19 0 1 1 316 55Q316 66 297 86" fill="#057E62" />
      <Circle cx="297" cy="55" r="7" fill="#E7FFF4" />
      <Path d="M37 44Q40 56 52 59Q40 62 37 74Q34 62 22 59Q34 56 37 44" fill="#FFB044" />
      <Path d="M329 141Q331 149 339 151Q331 153 329 161Q327 153 319 151Q327 149 329 141" fill="#1DAD83" />
    </Svg>
  );
}
