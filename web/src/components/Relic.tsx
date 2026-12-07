// A small object in the theme's material, turning slowly above the world's home page. It is plain CSS 3D (see "relic" in
// styles.css): every material shows one of these and the rest stay hidden, so themes without a material show nothing.
export function Relic({ initial }: { initial: string }) {
  const face = (n: number) => Array.from({ length: n }, (_, i) => <i key={i} />)
  return (
    <div className="relic" aria-hidden="true">
      <div className="relic-turn">
        <div className="gem"><div className="cap">{face(4)}</div><div className="cap flip">{face(4)}</div></div>
        <div className="coin">{face(12)}<b>{initial}</b></div>
        <div className="gyro">{face(3)}<b /></div>
        <div className="seal"><span>{initial}</span></div>
        <div className="planet"><b /><i /></div>
        <div className="globe">{face(6)}<b /></div>
        <div className="blob"><b /></div>
      </div>
    </div>
  )
}
