/** A checkpoint's picture: a teal beacon with a numbered plate over a glowing pad. */
export function CheckpointPic({ size, n = 1 }: { size: number; n?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <ellipse cx={32} cy={52} rx={24} ry={8} fill="#35d6c1" fillOpacity={0.35} stroke="#35d6c1" strokeWidth={2.5} />
      <rect x={30} y={22} width={4} height={30} fill="#8a9aa0" />
      <rect x={18} y={6} width={28} height={20} rx={3} fill="#35d6c1" stroke="#06302b" strokeWidth={2} />
      <text x={32} y={22} textAnchor="middle" fontSize={16} fontWeight={700} fill="#04201c">
        {n}
      </text>
    </svg>
  );
}
