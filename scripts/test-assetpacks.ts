// Imported asset packs: reading what a picture is for from its folders and name, grouping variants, sizes, facing, folder corrections, and
// furnishing a dungeon from a pack.
// Run: npx esbuild scripts/test-assetpacks.ts --bundle --platform=node --format=esm --outfile=<temp>/test-assetpacks.mjs && node <temp>/test-assetpacks.mjs
import { generateDungeon, defaultOptions } from '../web/src/tabletop/dungeon'
import { fixFor, groupPack, packAssets, packUrl, readPath, type PackFile, type PackSettings } from '../web/src/tabletop/packs'
import { PICTURE_URL } from '../web/src/tabletop/mapdoc'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const fns = (p: string) => readPath(p).fns.join(',')

// A pack laid out like Forgotten Adventures (sizes in the names, deep folders, variants A1/A2, colours and materials in the names)
const FA = [
  'FA_Assets/!Core_Settlements/Furniture/Seating/Thrones/Throne_Leather_Red_Metal_Black_A1_1x2.png',
  'FA_Assets/!Core_Settlements/Furniture/Seating/Thrones/Throne_Leather_Red_Metal_Black_A2_1x2.png',
  'FA_Assets/!Core_Settlements/Furniture/Seating/Chairs/Chair_Wood_Ashen_A1_1x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Altars/Altar_Stone_Earthy_A_2x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Altars/Altar_Stone_Earthy_Runner_Black_A_2x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Tables/Rectangle_Tables/Table_Rectangle_Wood_Light_4x2.png',
  'FA_Assets/!Core_Settlements/Furniture/Tables/Rectangle_Tables/Table_Rectangle_Wood_Light_A1_2x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Tables/Rectangle_Tables/Filled/Arranged_Tables_with_Chairs/Table_Arrangement_Wood_Walnut_Filled_A1_2x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Tables/Table_Runners/Table_Runner_Red_A_2x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Shelves/Bookshelves/Bookshelf_Wood_Dark_A1_4x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Bedding/Bedrolls_and_Sleeping_Bags/Bedrolls/Bedroll_Blue_A1_1x2.png',
  'FA_Assets/!Core_Settlements/Lightsources/Torches_and_Sconces/Lit/Sconce_Orange_A_Lit_1x1.png',
  'FA_Assets/!Core_Settlements/Lightsources/Torches_and_Sconces/Outdoor_Torch/Torch_Stake_Wood_Dark_Lit_A1_1x1.png',
  'FA_Assets/!Core_Settlements/Lightsources/Torches_and_Sconces/Outdoor_Torch/Broken/Torch_Stake_Wood_Ashen_Lit_A1_Fallen_Broken_1x2.png',
  'FA_Assets/!Core_Settlements/Lightsources/Interior_Wall_Lights/Wall_Light_Metal_Gold_Lit_A1_1x1.png',
  'FA_Assets/!Core_Settlements/Lightsources/Candles/Candle_Red_Large_A_1x1.png',
  'FA_Assets/!Core_Settlements/Burial_and_Graves/Sarcophagi/Sarcophagus_Stone_Slate_A_2x3.png',
  'FA_Assets/!Core_Settlements/Burial_and_Graves/Sarcophagi/Sarcophagus_Stone_Slate_Lid_A_2x3.png',
  'FA_Assets/!Core_Settlements/Clutter/Kitchenware/Dishes/Platter_Metal_Gray_A_1x1.png',
  'FA_Assets/!Core_Settlements/Clutter/Treasure/Coins/Coin_Pile_Gold_A_2x2.png',
  'FA_Assets/!Core_Settlements/Clutter/Paper_Goods/Books_and_Tomes/Book_Red_A_1x1.png',
  'FA_Assets/!Core_Settlements/Combat/Armor/Chest_and_Arms/Armor_Chest_Leather_Black_A_1x1.png',
  'FA_Assets/!Core_Settlements/Combat/Weapons/Staves/Staff_of_Fire_A_1x1.png',
  'FA_Assets/!Core_Settlements/Combat/Weapons/Weapon_Racks/Weapon_Rack_Wood_Light_Empty_A_2x1.png',
  'FA_Assets/!Core_Settlements/Decor/Restraints_and_Torture/Torture_Chairs/Torture_Chair_Wood_Dark_A_1x1.png',
  'FA_Assets/!Core_Settlements/Decor/Pottery/Amphoras/Amphora_Clay_Brown_A1_1x1.png',
  'FA_Assets/!Core_Settlements/Structures/Building/Walls_and_Curbs/Wall_Stone_G/Wall_Stone_Slate_G_Straight_Path.png',
  'FA_Assets/!Core_Settlements/Structures/Water_Structures/Fountains/Empty/Fountain_Empty_Stone_Sandstone_Cut_Large_SemiCircle_A_3x2.png',
  'FA_Assets/!Core_Settlements/Structures/Building/Doors/Manholes/Manhole_Metal_Gray_A_1x1.png',
  'FA_Assets/!Core_Settlements/Structures/Rubble/Rubble_Piles/Mixed/Rubble_Pile_Stone_Volcanic_A_2x2.png',
  'FA_Assets/!Core_Settlements/Textures/Stone_Floors/Cobblestone_A_05.jpg',
  'FA_Assets/!Effects/Webs/Cobwebs/Cobweb_White_A_2x2.png',
  'FA_Assets/!Effects/Fire/Templates/Fire_Purple_Template_Circle_15ft_A_3x3.png',
  'FA_Assets/Underdark/!Wilderness/Flora/Mushrooms/Underdark_Mushroom_Blue2_A_1x1.png',
  'FA_Assets/!Core_Settlements/Furniture/Tables/Misc_Tables/Fancy/Table_Fancy_HalfCircle_Wood_Ashen_A_2x1.png',
]
// A pack laid out like Kenney's (no sizes in the names, flat folders, words in lower case)
const KENNEY = ['PNG/Props/barrel.png', 'PNG/Props/barrelOpen.png', 'PNG/Props/chest_closed.png', 'PNG/Props/torch_wall.png', 'PNG/Tiles/tile_0042.png', 'PNG/Props/table_large.png', 'License.png']

// ---- reading a path ----
check('the name says what it is, the looks do not ("Altar_Stone" is an altar, not a rock)', fns(FA[3]) === 'altar')
check('an altar with a runner on it is still an altar', fns(FA[4]) === 'altar')
check('a throne among seating is a throne', fns(FA[0]) === 'throne')
check('a chair is a seat', fns(FA[2]) === 'seat')
check('a table is a table; tables drawn with their chairs are not furnishing (the generator sets the chairs)', fns(FA[6]) === 'table' && fns(FA[7]) === '')
check('a table runner is cloth, not a table', fns(FA[8]) === '')
check('a bookshelf is a bookcase', fns(FA[9]) === 'bookcase')
check('bedrolls are bedrolls, not beds', fns(FA[10]) === 'bedroll')
check('a sconce is a wall light, a torch on a stake stands', fns(FA[11]) === 'light-wall' && fns(FA[12]).includes('light-stand'))
check('candles give light', fns(FA[15]).includes('candles'))
check('a sarcophagus is a tomb; its lid alone is not', fns(FA[16]) === 'tomb' && fns(FA[17]) === '')
check('small things for tables are left out; treasure among them is kept', readPath(FA[18]).skip && readPath(FA[20]).skip && !readPath(FA[19]).skip && fns(FA[19]) === 'hoard')
check('armour and a single weapon are not a weapon rack; a weapon rack is', fns(FA[21]) === '' && fns(FA[22]) === '' && fns(FA[23]) === 'weapons')
check('a torture chair is torture, not a seat', fns(FA[24]) === 'torture')
check('pottery is storage', fns(FA[25]) === 'storage')
check('wall pieces, paths, textures and templates are not things', readPath(FA[26]).skip && readPath(FA[30]).skip && readPath(FA[32]).skip)
check('a piece of a fountain is not a fountain; a "semi circle" is no magic circle', fns(FA[27]) === '' && !fns(FA[34]).includes('ritual'))
check('a manhole is a hatch, even among doors', !readPath(FA[28]).skip && fns(FA[28]) === 'hatch')
check('rubble is rubble, cobwebs are webs even among effects, mushrooms are fungus', fns(FA[29]) === 'debris' && fns(FA[31]) === 'web' && fns(FA[33]) === 'fungus')
check('broken and fallen things are known as worn', readPath(FA[13]).worn && !readPath(FA[12]).worn)
check('lit things are known as lit', readPath(FA[11]).lit && !readPath(FA[2]).lit)
check('sizes in cells are read from the name', JSON.stringify(readPath(FA[16]).size) === '[2,3]' && readPath(FA[30]).size === null)
check('Kenney-style names are read too', fns(KENNEY[0]) === 'storage' && fns(KENNEY[2]) === 'chest' && fns(KENNEY[3]) === 'light-wall' && fns(KENNEY[5]) === 'table' && fns(KENNEY[4]) === '')

// ---- grouping, sizes and facing ----
const settings: PackSettings = { ppc: 200, folders: {} }
const files: PackFile[] = [...FA.map((p) => ({ p })), ...KENNEY.map((p) => ({ p, pw: 64, ph: p.includes('table') ? 128 : 64 }))]
const groups = groupPack(files, settings)
const throne = groups.find((g) => g.name.startsWith('Throne'))!
check('variants of one thing are one group', throne.variants.length === 2 && groups.filter((g) => g.name.startsWith('Throne')).length === 1)
check('one name in two sizes is two things', groups.filter((g) => g.name === 'Table Rectangle Wood Light').length === 2)
check('a table four cells long can be a long table', groups.find((g) => g.name === 'Table Rectangle Wood Light' && g.w === 4)!.fns.includes('long-table'))
const kenney = groupPack(KENNEY.map((p) => ({ p, pw: 64, ph: p.includes('table') ? 128 : 64 })), { ppc: 64, folders: {} })
check('without a size in the name, the size comes from the pixels and the pixels per cell', JSON.stringify([kenney.find((g) => g.name === 'barrel')!.w, kenney.find((g) => g.name === 'table large')!.h]) === '[1,2]')
check('torches and sconces have their back on the right, standing torches and wall lights at the top', groups.find((g) => g.name.startsWith('Sconce'))!.facing === 90 && groups.find((g) => g.name.startsWith('Torch Stake'))!.facing === 0 && groups.find((g) => g.name.startsWith('Wall Light'))!.facing === 0)

// ---- corrections of whole folders ----
const folders = {
  'FA_Assets/!Core_Settlements/Clutter': { skip: false, fns: ['storage' as const] },
  'FA_Assets/!Core_Settlements/Clutter/Treasure': { fns: ['hoard' as const] },
  'FA_Assets/!Core_Settlements/Lightsources': { facing: 270 as const },
  'FA_Assets/!Core_Settlements/Furniture/Altars': { skip: true },
}
check('a folder correction is inherited, and a deeper one wins part by part', fixFor(folders, 'FA_Assets/!Core_Settlements/Clutter/Treasure/Coins').fns!.join() === 'hoard' && fixFor(folders, 'FA_Assets/!Core_Settlements/Clutter/Treasure/Coins').skip === false && fixFor(folders, 'FA_Assets/!Core_Settlements/Clutter/Kitchenware').fns!.join() === 'storage')
const fixed = groupPack(files, { ppc: 200, folders })
check('corrections change what things are for, their facing, and leave folders out', fixed.find((g) => g.name.startsWith('Platter'))!.fns.join() === 'storage' && !fixed.find((g) => g.name.startsWith('Platter'))!.skip
  && fixed.find((g) => g.name.startsWith('Sconce'))!.facing === 270 && fixed.filter((g) => g.name.startsWith('Altar')).every((g) => g.skip))
check('a corrected thing is no longer marked as guessed', !fixed.find((g) => g.name.startsWith('Platter'))!.guessed && throne.guessed)

// ---- what the generator gets ----
const assets = packAssets('fa-1', groups)
const sconce = assets.find((a) => a.name.startsWith('Sconce'))!
check('worn, left out and unknown things are not used for furnishing', !assets.some((a) => a.name.includes('Broken') || a.name.startsWith('Platter') || a.name.startsWith('Wall Stone')))
check('a picture drawn sideways is turned for the generator: its size is as if its back were at the top', sconce.facing === 90 && sconce.w === 1 && sconce.h === 1 && assets.find((a) => a.name.startsWith('Bookshelf'))!.w === 4)
check('unlit wall lights give no light; lit ones and candles do', sconce.glow === true && assets.find((a) => a.name.startsWith('Candle'))!.glow === true)
check('rugs and coins lie on the floor, webs above', assets.find((a) => a.name.startsWith('Coin'))!.layer === 'floor' && assets.find((a) => a.name.startsWith('Cobweb'))!.layer === 'top')
const url = packUrl('fa-1', 'FA_Assets/!Core_Settlements/Odd & Ends/Bob\'s (1) chair_1x1.png')
check('picture addresses are encoded and allowed on maps', url.includes('Odd%20%26%20Ends') && PICTURE_URL.test(url) && PICTURE_URL.test(sconce.image!) && !PICTURE_URL.test('/api/asset-packs/fa-1/../../etc/passwd.png'))

// ---- furnishing a dungeon from a pack ----
const lib = { id: 'fa-1', name: 'FA', assets }
let fromPack = 0, turned = 0, wrong = 0, variantsUsed = new Set<string>(), objects = 0
for (const seed of [3, 17, 99, 1234, 777]) {
  const r = generateDungeon(50, 40, { ...defaultOptions(seed), libraries: [lib], kind: 'temple', intensity: 'lavish' })
  for (const o of r.doc.objects) {
    objects++
    if (o.image?.startsWith('/api/asset-packs/fa-1/')) { fromPack++; variantsUsed.add(o.image) }
    if (o.image?.includes('/Sconce_')) {
      // the picture's back is on its right (facing 90): turned by rot, the back points rot + 90 clockwise from up, and there must be wall
      const back = (o.rot + 90) % 360, dx = back === 90 ? 1 : back === 270 ? -1 : 0, dy = back === 0 ? -1 : back === 180 ? 1 : 0
      const cx = Math.floor(o.x + dx * 0.6), cy = Math.floor(o.y + dy * 0.6)
      const floor = r.doc.floor[cy]?.[cx]
      if (floor === undefined || floor === '0') turned++; else wrong++
    }
  }
}
check('a dungeon can be furnished from a pack alone', fromPack > 20 && fromPack === objects, `${fromPack} of ${objects}`)
check('wall lights of the pack are turned by their facing: their backs are against walls', turned > 10 && wrong === 0, `${turned} right, ${wrong} wrong`)
check('variants are used', [...variantsUsed].some((u) => u.includes('_A2_')) || variantsUsed.size > 5)

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nall passed')
