// npx esbuild scripts/test-health.ts --bundle --platform=node --format=esm --outfile=$TEMP/h.mjs && node $TEMP/h.mjs
import { healthWord, redact } from '../server/src/tabletop'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

check('full hit points look unhurt', healthWord({ value: 20, max: 20 }) === 'Unhurt' && healthWord({ max: 20 }) === 'Unhurt')
check('more than half is hurt', healthWord({ value: 11, max: 20 }) === 'Hurt')
check('half or less is bloodied', healthWord({ value: 10, max: 20 }) === 'Bloodied' && healthWord({ value: 6, max: 20 }) === 'Bloodied')
check('a quarter or less is near death', healthWord({ value: 5, max: 20 }) === 'Near death' && healthWord({ value: 1, max: 20 }) === 'Near death')
check('none left is down', healthWord({ value: 0, max: 20 }) === 'Down' && healthWord({ value: -3, max: 20 }) === 'Down')
check('no maximum says nothing', healthWord(undefined) === null && healthWord({ value: 3 }) === null)

const tok = { id: 't', sceneId: 's', name: 'Ogre', x: 0, y: 0, size: 2, rotation: 0, image: '', color: '', pageId: null, hidden: false, locked: false, owners: ['owner'], z: 0, data: { hp: { value: 9, max: 59 }, ac: 11, hpPrivate: true } }
const plain = redact('player', 'p', tok as any)
check('hidden hit points stay hidden', !('hp' in plain.data) && !('ac' in plain.data) && !('health' in plain.data))
const worded = redact('player', 'p', tok as any, true)
check('with health words the player is told how it looks', !('hp' in worded.data) && worded.data.health === 'Near death')
check('the GM and the owner still see the numbers', (redact('gm', 'g', tok as any, true).data.hp as any).value === 9 && (redact('player', 'owner', tok as any, true).data.hp as any).value === 9)
check('open hit points get no word', !('health' in redact('player', 'p', { ...tok, data: { hp: { value: 9, max: 59 } } } as any, true).data))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
