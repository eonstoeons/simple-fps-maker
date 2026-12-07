/**
 * A few custom icons drawn in the same style as lucide (24px grid, 2px
 * strokes) for map tools lucide has no good symbol for.
 */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const RoomIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="1" />
    <rect x="7" y="8" width="10" height="8" strokeDasharray="2 2" strokeWidth={1.5} />
  </Svg>
);

export const CorridorIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 8h13v13" />
    <path d="M3 14h7v7" />
  </Svg>
);

export const StairsIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 20h5v-5h5v-5h5V5h3" />
    <path d="M3 20h18" strokeWidth={1.5} opacity={0.5} />
  </Svg>
);

export const FloorIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 9h12l4 11H2z" />
    <path d="M12 9v11M4 14.5h16" strokeWidth={1.5} />
  </Svg>
);

export const CeilingIcon = (p: P) => (
  <Svg {...p}>
    <path d="M2 4h20l-4 11H6z" />
    <path d="M12 4v11M4 9.5h16" strokeWidth={1.5} />
    <path d="M12 19v2" />
  </Svg>
);

export const StartIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M10 8.5l5 3.5-5 3.5z" fill="currentColor" />
  </Svg>
);

/** A doorway with an arrow going out of it: where the map ends. */
export const ExitIcon = (p: P) => (
  <Svg {...p}>
    <path d="M13 4H6v16h7" />
    <path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
  </Svg>
);

export const LogoMark = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
    <rect x="1" y="1" width="30" height="30" rx="4" fill="#f2a33a" />
    <path d="M7 24V12l9-5 9 5v12" fill="none" stroke="#111214" strokeWidth="2.6" strokeLinejoin="round" />
    <path d="M12.5 24v-6h7v6" fill="#111214" />
    <circle cx="16" cy="13.5" r="2" fill="#111214" />
  </svg>
);
