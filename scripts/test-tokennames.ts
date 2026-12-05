// Run: npx esbuild scripts/test-tokennames.ts --bundle --platform=node --format=esm --outfile=$env:TEMP/t.mjs; node $env:TEMP/t.mjs
import { nextName } from '../web/src/lib/tokenNames'
import { turnIsMine } from '../web/src/lib/turnNotice'

let failed = 0
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++ }

check('a copy of a numbered token takes the next number', nextName('Goblin 3', ['Goblin 1', 'Goblin 2', 'Goblin 3']) === 'Goblin 4')
check('a copy of an unnumbered token starts at 2', nextName('Ogre', ['Ogre']) === 'Ogre 2')
check('the highest number in use counts, not the one copied', nextName('Goblin 1', ['Goblin 1', 'Goblin 7']) === 'Goblin 8')
check('names are compared without case', nextName('goblin', ['Goblin 4']) === 'goblin 5')
check('other names do not count', nextName('Wolf', ['Werewolf 9', 'Wolf']) === 'Wolf 2')
check('a name that is only a number stays as it is', nextName('12', ['12']) === '12')

const tok = (owners: string[]) => ({ owners })
check('my turn begins', turnIsMine('a', 'b', true, (id) => (id === 'b' ? tok(['me']) : tok([])), 'me'))
check('someone else’s turn', !turnIsMine('a', 'b', true, () => tok(['you']), 'me'))
check('the same turn again is not news', !turnIsMine('b', 'b', true, () => tok(['me']), 'me'))
check('no combat, no turn', !turnIsMine(null, 'b', false, () => tok(['me']), 'me'))

if (failed) { console.log(`${failed} failed`); process.exit(1) }
console.log('all passed')
