/** A bar of the hit points left: its colour (from the theme) says whether they are many, half gone or few. */
export function HpBar({ ratio }: { ratio: number }) {
  const r = Math.max(0, Math.min(1, ratio))
  return <div className="tt-hpbar" aria-hidden><span data-level={r > 0.5 ? 'good' : r > 0.25 ? 'mid' : 'low'} style={{ width: `${r * 100}%` }} /></div>
}
