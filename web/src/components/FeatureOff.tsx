import { PowerOff } from 'lucide-react'
import { useIsGm } from '../lib/access'
import type { Feature } from '../lib/features'
import { useStore } from '../store'

/** Shown in place of a view whose feature a GM turned off for the world. */
export function FeatureOff({ feature }: { feature: Feature }) {
  const gm = useIsGm()
  return (
    <div className="view feature-off">
      <h1>{feature.label}</h1>
      <p className="muted row"><PowerOff size={16} /> {feature.label} is turned off for this world.</p>
      {gm
        ? <button className="btn" onClick={() => useStore.getState().navigate({ type: 'settings', section: 'features' })}>Turn it on in Settings</button>
        : <p className="muted">A GM can turn it on again.</p>}
    </div>
  )
}
