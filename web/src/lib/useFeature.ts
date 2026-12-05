import { useStore } from '../store'
import { featureOnIn } from './features'

type State = ReturnType<typeof useStore.getState>
const switchesIn = (s: State) => s.workspaces.find((w) => w.id === s.wsId)?.settings?.features

/** Is this feature on in the open world? A GM can turn features off for everyone (Settings, Features); all are on by default. */
export const useFeature = (id: string): boolean => useStore((s) => featureOnIn(switchesIn(s), id))

/** The same, outside React. */
export const featureOn = (id: string): boolean => featureOnIn(switchesIn(useStore.getState()), id)
