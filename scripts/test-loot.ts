import { parseLoot } from '../web/src/tabletop/loot'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const a = parseLoot('Longsword, 3 arrows; a potion of healing\n12 gp, 5 silver, Rope x2')
check('things are split and counted', JSON.stringify(a.items) === JSON.stringify([{ name: 'Longsword', qty: 1 }, { name: 'Arrows', qty: 3 }, { name: 'Potion of healing', qty: 1 }, { name: 'Rope', qty: 2 }]), JSON.stringify(a.items))
check('coins by short name and by word', a.coins.gp === 12 && a.coins.sp === 5 && !a.coins.cp)
check('the same thing twice adds up', parseLoot('arrows, 2 arrows').items[0].qty === 3)
check('coins add up too', parseLoot('3 gp, 4 gold pieces').coins.gp === 7)
check('nothing gives nothing', parseLoot(' , ;').items.length === 0 && !Object.keys(parseLoot('').coins).length)
check('a name with a number inside stays whole', parseLoot('Wand of the War Mage +1').items[0].name === 'Wand of the War Mage +1')

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
