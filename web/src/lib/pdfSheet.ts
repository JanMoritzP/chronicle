import { PDFButton, PDFCheckBox, PDFDocument, PDFTextField, StandardFonts, drawEllipse, rgb, type PDFField, type PDFFont } from 'pdf-lib'
import { attackDamage, attackNumbers, attacksPerAction } from './derived'
import {
  ABILITIES, SKILLS, abilityMod, armorClass, initiativeBonus, passivePerception, proficiency, saveBonus, signed, skillBonus, spellAttack, spellDC, usesOf, walkSpeed,
  type Ability, type Feature, type Sheet,
} from './sheet'

// Fills the fillable three-page 5e character sheet from a character's sheet. The blank form is the publisher's, so it is not shipped:
// the server owner uploads it (Settings, Character sheet PDF) and the server keeps it (routes/sheetpdf.ts).
// The field names are the PDF's own, odd spaces included. The form stays fillable, so a player can go on writing in it.

const ABILITY_NAME: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }
/** The big box of each ability takes the modifier and the oval below it the score, as the app's sheet shows them. */
const SCORE: Record<Ability, [mod: string, score: string, save: string, saveMark: string]> = {
  str: ['STR', 'STRmod', 'ST Strength', 'Check Box 11'],
  dex: ['DEX', 'DEXmod ', 'ST Dexterity', 'Check Box 18'],
  con: ['CON', 'CONmod', 'ST Constitution', 'Check Box 19'],
  int: ['INT', 'INTmod', 'ST Intelligence', 'Check Box 20'],
  wis: ['WIS', 'WISmod', 'ST Wisdom', 'Check Box 21'],
  cha: ['CHA', 'CHamod', 'ST Charisma', 'Check Box 22'],
}
/** Each skill's field; their proficiency marks are Check Box 23 to 40 in the same (alphabetical) order. */
const SKILL_FIELD: Record<string, string> = {
  acrobatics: 'Acrobatics', 'animal handling': 'Animal', arcana: 'Arcana', athletics: 'Athletics', deception: 'Deception ', history: 'History ', insight: 'Insight',
  intimidation: 'Intimidation', investigation: 'Investigation ', medicine: 'Medicine', nature: 'Nature', perception: 'Perception ', performance: 'Performance',
  persuasion: 'Persuasion', religion: 'Religion', 'sleight of hand': 'SleightofHand', stealth: 'Stealth ', survival: 'Survival',
}
const WEAPON_ROWS = [['Wpn Name', 'Wpn1 AtkBonus', 'Wpn1 Damage'], ['Wpn Name 2', 'Wpn2 AtkBonus ', 'Wpn2 Damage '], ['Wpn Name 3', 'Wpn3 AtkBonus  ', 'Wpn3 Damage ']]
const DEATH_SAVES = { ok: ['Check Box 12', 'Check Box 13', 'Check Box 14'], fail: ['Check Box 15', 'Check Box 16', 'Check Box 17'] }

/** The rows of the spell page, by spell level (0 is cantrips): the "Spells" fields top to bottom, their "prepared" boxes, and the slot fields
 * ("SlotsRemaining" is printed as "Slots expended"). */
const SPELL_PAGE: { rows: string[]; marks?: string[]; slots?: number }[] = [
  { rows: ['1014', '1016', '1017', '1018', '1019', '1020', '1021', '1022'] },
  { slots: 19, rows: ['1015', '1023', '1024', '1025', '1026', '1027', '1028', '1029', '1030', '1031', '1032', '1033'], marks: ['251', '309', '3010', '3011', '3012', '3013', '3014', '3015', '3016', '3017', '3018', '3019'] },
  { slots: 20, rows: ['1046', '1034', '1035', '1036', '1037', '1038', '1039', '1040', '1041', '1042', '1043', '1044', '1045'], marks: ['313', '310', '3020', '3021', '3022', '3023', '3024', '3025', '3026', '3027', '3028', '3029', '3030'] },
  { slots: 21, rows: ['1048', '1047', '1049', '1050', '1051', '1052', '1053', '1054', '1055', '1056', '1057', '1058', '1059'], marks: ['315', '314', '3031', '3032', '3033', '3034', '3035', '3036', '3037', '3038', '3039', '3040', '3041'] },
  { slots: 22, rows: ['1061', '1060', '1062', '1063', '1064', '1065', '1066', '1067', '1068', '1069', '1070', '1071', '1072'], marks: ['317', '316', '3042', '3043', '3044', '3045', '3046', '3047', '3048', '3049', '3050', '3051', '3052'] },
  { slots: 23, rows: ['1074', '1073', '1075', '1076', '1077', '1078', '1079', '1080', '1081'], marks: ['319', '318', '3053', '3054', '3055', '3056', '3057', '3058', '3059'] },
  { slots: 24, rows: ['1083', '1082', '1084', '1085', '1086', '1087', '1088', '1089', '1090'], marks: ['321', '320', '3060', '3061', '3062', '3063', '3064', '3065', '3066'] },
  { slots: 25, rows: ['1092', '1091', '1093', '1094', '1095', '1096', '1097', '1098', '1099'], marks: ['323', '322', '3067', '3068', '3069', '3070', '3071', '3072', '3073'] },
  { slots: 26, rows: ['10101', '10100', '10102', '10103', '10104', '10105', '10106'], marks: ['325', '324', '3074', '3075', '3076', '3077', '3078'] },
  { slots: 27, rows: ['10108', '10107', '10109', '101010', '101011', '101012', '101013'], marks: ['327', '326', '3079', '3080', '3081', '3082', '3083'] },
]

/** The details of the second page: one-line fields, and boxes of several lines. */
const LOOKS = { age: 'Age', height: 'Height', weight: 'Weight', eyes: 'Eyes', skin: 'Skin', hair: 'Hair', faction: 'FactionName' } as const
const PERSONA = { traits: 'PersonalityTraits ', ideals: 'Ideals', bonds: 'Bonds', flaws: 'Flaws', allies: 'Allies', backstory: 'Backstory' } as const
const BOXES = ['AttacksSpellcasting', 'ProficienciesLang', 'Equipment', 'Treasure', 'Features and Traits', 'Feat+Traits', ...Object.values(PERSONA)]
/** Every field the export writes, to check an uploaded PDF before it is kept. */
const TEXT_FIELDS = [
  'CharacterName', 'CharacterName 2', 'ClassLevel', 'Background', 'PlayerName', 'Race ', 'Alignment', 'XP', 'Inspiration', 'ProfBonus', 'Passive',
  'AC', 'Initiative', 'Speed', 'HPMax', 'HPCurrent', 'HPTemp', 'HDTotal', 'HD', 'CP', 'SP', 'EP', 'GP', 'PP',
  'Spellcasting Class 2', 'SpellcastingAbility 2', 'SpellSaveDC  2', 'SpellAtkBonus 2', ...Object.values(LOOKS),
  ...Object.values(SCORE).flatMap((x) => x.slice(0, 3)), ...Object.values(SKILL_FIELD), ...WEAPON_ROWS.flat(), ...BOXES,
  ...SPELL_PAGE.flatMap((b) => [...b.rows.map((r) => `Spells ${r}`), ...(b.slots ? [`SlotsTotal ${b.slots}`, `SlotsRemaining ${b.slots}`] : [])]),
]
const CHECK_BOXES = [
  ...Object.values(SCORE).map((x) => x[3]), ...Object.keys(SKILL_FIELD).map((_, i) => `Check Box ${23 + i}`), ...DEATH_SAVES.ok, ...DEATH_SAVES.fail,
  ...SPELL_PAGE.flatMap((b) => (b.marks ?? []).map((m) => `Check Box ${m}`)),
]

/**
 * Why a PDF cannot be used as the blank sheet, or null when it can: it must be the fillable 5e character sheet, with its fields
 * under the names this file writes. Other versions of the sheet name their fields differently.
 */
export async function templateProblem(bytes: ArrayBuffer | Uint8Array): Promise<string | null> {
  let doc: PDFDocument
  try { doc = await PDFDocument.load(bytes) } catch { return 'This PDF could not be read. It may be damaged or protected with a password.' }
  const fields = new Map<string, PDFField>(doc.getForm().getFields().map((f) => [f.getName(), f]))
  if (!fields.size) return 'This PDF has no form to fill in. Use the fillable 5e character sheet (5E_CharacterSheet_Fillable.pdf).'
  const missing = [...TEXT_FIELDS.filter((n) => !(fields.get(n) instanceof PDFTextField)), ...CHECK_BOXES.filter((n) => !(fields.get(n) instanceof PDFCheckBox))]
  if (!missing.length) return null
  return `This PDF is not the fillable 5e character sheet Chronicle knows: ${missing.length} of its fields are missing, such as ${missing.slice(0, 3).map((n) => `"${n.trim()}"`).join(', ')}. Use 5E_CharacterSheet_Fillable.pdf, the three-page sheet.`
}

/** A box of several lines; what does not fit goes on in `spill`, a box on the second page, before what the player wrote there (`after`). */
export interface PdfBox { field: string; lines: string[]; spill?: { field: string; after: string[] } }
export interface PdfPlan { text: Record<string, string>; checks: string[]; boxes: PdfBox[] }

const usageText = (f: Feature) => {
  const n = usesOf(f)
  if (f.usage?.type === 'recharge') return ` (recharge ${f.usage.min}${f.usage.min < 6 ? '-6' : ''})`
  if (n == null) return f.usage?.type === 'rest' ? ' (once a short or long rest)' : ''
  return ` (${n}/${f.usage?.type === 'rest' ? 'short or long rest' : 'long rest'}${f.used ? `, ${Math.max(0, n - f.used)} left` : ''})`
}
const featureLine = (f: Feature, kind = '') => `${f.name}${kind}${usageText(f)}.${f.text.trim() ? ` ${f.text.trim().replace(/\s+/g, ' ')}` : ''}`

/** A weapon attack as the sheet's attack rows show it: its bonus, and its damage with the damage type. */
function weapon(s: Sheet, f: Feature): [name: string, bonus: string, damage: string] {
  return [f.name, signed(attackNumbers(s, f.attack!).hit), attackDamage(s, f.attack!).text]
}

/** What goes where on the PDF, from the sheet alone: no PDF library, so it can be tested on its own. */
export function characterPdfFields(s: Sheet): PdfPlan {
  const text: Record<string, string> = {}
  const checks: string[] = []
  const put = (field: string, value: string | number | null | undefined) => { if (value != null && String(value).trim() !== '') text[field] = String(value) }
  const classes = (s.classes ?? []).filter((c) => c.name.trim())
  const profs = s.profs ?? { saves: [], skills: {} }

  put('CharacterName', s.name)
  put('CharacterName 2', s.name)
  put('ClassLevel', classes.map((c) => `${c.name.trim()} ${c.level}${c.subclass?.trim() ? ` (${c.subclass.trim()})` : ''}`).join(' / '))
  put('Background', s.background)
  put('PlayerName', s.player)
  put('Race ', s.species)
  put('Alignment', s.alignment)
  put('XP', s.xp)
  if (s.inspiration) put('Inspiration', 'X')
  put('ProfBonus', signed(proficiency(s)))

  for (const a of ABILITIES) {
    const [mod, score, save, mark] = SCORE[a]
    put(mod, signed(abilityMod(s.abilities[a])))
    put(score, s.abilities[a])
    put(save, signed(saveBonus(s, a)))
    if (profs.saves.includes(a)) checks.push(mark)
  }
  Object.keys(SKILLS).forEach((k, i) => {
    put(SKILL_FIELD[k], signed(skillBonus(s, k)))
    if (profs.skills[k]) checks.push(`Check Box ${23 + i}`)
  })
  put('Passive', passivePerception(s))

  put('AC', armorClass(s))
  put('Initiative', signed(initiativeBonus(s)))
  put('Speed', `${walkSpeed(s)} ft.`)
  put('HPMax', s.hp.max)
  put('HPCurrent', s.hp.current ?? s.hp.max)
  if (s.hp.temp) put('HPTemp', s.hp.temp)
  const dice = s.hitDice ?? []
  put('HDTotal', dice.map((d) => `${d.total}d${d.sides}`).join(' + '))
  put('HD', dice.map((d) => `${Math.max(0, d.total - d.used)}d${d.sides}`).join(', '))
  checks.push(...DEATH_SAVES.ok.slice(0, s.deathSaves?.ok ?? 0), ...DEATH_SAVES.fail.slice(0, s.deathSaves?.fail ?? 0))

  const attacks = s.features.actions.filter((f) => f.attack)
  attacks.slice(0, WEAPON_ROWS.length).forEach((f, i) => weapon(s, f).forEach((v, j) => put(WEAPON_ROWS[i][j], v)))
  const attackLines = attacks.slice(WEAPON_ROWS.length).map((f) => { const [n, b, d] = weapon(s, f); return `${n}: ${b} to hit, ${d}` })
  if (attacks.length && attacksPerAction(s) > 1) attackLines.push(`Attack action: ${attacksPerAction(s)} attacks.`)
  if (spellDC(s) != null) attackLines.push(`Spells: save DC ${spellDC(s)}, attack ${signed(spellAttack(s)!)}.`)
  if (s.spells?.trim()) attackLines.push(...s.spells.trim().split(/\n+/))

  const cur = s.currency
  if (cur) for (const k of ['cp', 'sp', 'ep', 'gp', 'pp'] as const) if (cur[k]) put(k.toUpperCase(), cur[k])

  const proficiencies = [
    profs.armor?.trim() && `Armor: ${profs.armor.trim()}`,
    profs.weapons?.trim() && `Weapons: ${profs.weapons.trim()}`,
    profs.tools?.trim() && `Other: ${profs.tools.trim()}`,
    s.languages.trim() && `Languages: ${s.languages.trim()}`,
  ].filter((x): x is string => !!x)

  const equipment = (s.inventory ?? []).map((it) => {
    const extra = [it.equipped && 'equipped', it.attuned && 'attuned', it.in && `in ${it.in}`, it.charges && `${it.charges.max - it.charges.used}/${it.charges.max} charges`].filter(Boolean)
    return `${it.qty > 1 ? `${it.qty} ` : ''}${it.name}${extra.length ? ` (${extra.join(', ')})` : ''}`
  })

  const features = [
    ...s.features.traits.map((f) => featureLine(f)),
    ...s.features.actions.filter((f) => !f.attack).map((f) => featureLine(f, ' (action)')),
    ...s.features.bonus.map((f) => featureLine(f, ' (bonus action)')),
    ...s.features.reactions.map((f) => featureLine(f, ' (reaction)')),
  ]

  // the second page: looks, personality, allies and story
  const d = s.details ?? {}
  for (const [k, field] of Object.entries(LOOKS)) put(field, d[k as keyof typeof LOOKS])
  /** What the player wrote, as lines; a blank line stays as a gap between paragraphs. */
  const lines = (t: string | undefined) => (t?.trim() ? t.trim().split('\n').map((l) => l.trim()) : [])

  // the spell page
  const spells = s.spellList ?? []
  const casting = [...new Set(spells.map((x) => x.class?.trim()).filter((x): x is string => !!x))]
  if (s.spellcasting?.ability || spells.length) {
    put('Spellcasting Class 2', (casting.length ? casting : classes.map((c) => c.name.trim())).join(' / '))
    if (s.spellcasting?.ability) put('SpellcastingAbility 2', ABILITY_NAME[s.spellcasting.ability])
    put('SpellSaveDC  2', spellDC(s))
    if (spellAttack(s) != null) put('SpellAtkBonus 2', signed(spellAttack(s)!))
  }
  const slots = (s.spellcasting?.slots ?? []).map((x) => ({ ...x }))
  const pact = s.spellcasting?.pact
  if (pact && pact.total > 0 && pact.level >= 1 && pact.level <= 9) {
    while (slots.length < pact.level) slots.push({ total: 0, used: 0 })
    slots[pact.level - 1] = { total: slots[pact.level - 1].total + pact.total, used: slots[pact.level - 1].used + pact.used }
  }
  SPELL_PAGE.forEach((block, level) => {
    const slot = level > 0 ? slots[level - 1] : undefined
    if (block.slots && slot && slot.total > 0) {
      put(`SlotsTotal ${block.slots}`, slot.total)
      if (slot.used > 0) put(`SlotsRemaining ${block.slots}`, Math.min(slot.used, slot.total))
    }
    const list = spells.filter((x) => x.level === level)
    // more spells than rows: the last row lists the rest
    const shown = list.length > block.rows.length ? [...list.slice(0, block.rows.length - 1), null] : list
    shown.forEach((sp, i) => {
      put(`Spells ${block.rows[i]}`, sp ? sp.name : list.slice(i).map((x) => x.name).join(', '))
      if (sp && block.marks && (sp.prepared || sp.always)) checks.push(`Check Box ${block.marks[i]}`)
    })
  })

  return {
    text,
    checks,
    boxes: [
      { field: 'AttacksSpellcasting', lines: attackLines },
      { field: 'ProficienciesLang', lines: proficiencies },
      { field: 'Equipment', lines: equipment, spill: { field: 'Treasure', after: lines(d.treasure) } },
      { field: 'Features and Traits', lines: features, spill: { field: 'Feat+Traits', after: lines(d.features) } },
      ...Object.entries(PERSONA).map(([k, field]) => ({ field, lines: lines(d[k as keyof typeof PERSONA]) })),
    ],
  }
}

const SIZES = [8, 7, 6, 5, 4]
/** Lines broken at spaces to fit a width. Done here, not left to pdf-lib, so what is measured is what is drawn. */
function wrap(font: PDFFont, size: number, width: number, lines: string[]): string[] {
  const out: string[] = []
  for (const line of lines) {
    let cur = ''
    for (const word of line.split(' ')) {
      const next = cur ? `${cur} ${word}` : word
      if (cur && font.widthOfTextAtSize(next, size) > width) { out.push(cur); cur = word } else cur = next
    }
    out.push(cur)
  }
  return out
}
type Rect = { width: number; height: number }
export type PdfImage = { bytes: Uint8Array; png: boolean }
// pdf-lib draws a multiline field inside a border and a padding, its lines 1.2 times the font height apart. Helvetica is not
// embedded, and a viewer without it draws a stand-in that can be a little wider: the lines keep some room to the right.
const inner = (r: Rect) => ({ width: (r.width - 6) * 0.95, height: r.height - 4 })
const fits = (font: PDFFont, size: number, r: Rect, lines: string[]) => wrap(font, size, inner(r).width, lines).length * font.heightAtSize(size) * 1.2 <= inner(r).height

/**
 * The filled PDF. `template` is the blank form, checked with `templateProblem` when it was uploaded; `images` the portrait and the faction symbol
 * for their frames on the second page, each a PNG or JPEG.
 * Text the PDF's standard font cannot draw (a minus sign, letters outside Western European) is replaced, so the export never fails on it.
 */
export async function characterPdf(s: Sheet, template: ArrayBuffer | Uint8Array, images: { portrait?: PdfImage | null; symbol?: PdfImage | null } = {}): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.load(template)
  const form = doc.getForm()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const drawable = new Set(font.getCharacterSet())
  const clean = (t: string) => [...t.replace(/−/g, '-').replace(/\r/g, '')].map((c) => (c === '\n' || drawable.has(c.codePointAt(0)!) ? c : '?')).join('')
  const plan = characterPdfFields(s)

  for (const [name, value] of Object.entries(plan.text)) {
    const f = form.getTextField(name)
    // the attack rows are set to 12 points, too big for "1d8+3 slashing": 0 lets the text shrink to fit
    f.acroField.setDefaultAppearance('/Helv 0 Tf 0 g')
    f.setText(clean(value).replace(/\n/g, ' '))
    f.updateAppearances(font)
  }
  // a filled dot drawn as a shape: the PDF's own mark is a ZapfDingbats letter, which some viewers and printers leave out
  for (const name of plan.checks) {
    const box = form.getCheckBox(name)
    box.check()
    box.updateAppearances((_, w) => {
      const { width, height } = w.getRectangle()
      const r = Math.max(1, Math.min(width, height) / 2 - 1)
      return { normal: { on: drawEllipse({ x: width / 2, y: height / 2, xScale: r, yScale: r, color: rgb(0, 0, 0), borderColor: undefined, borderWidth: 0 }), off: [] } }
    })
  }

  const setBox = (name: string, lines: string[]) => {
    const f = form.getTextField(name)
    const r = f.acroField.getWidgets()[0].getRectangle()
    const size = SIZES.find((z) => fits(font, z, r, lines)) ?? SIZES[SIZES.length - 1]
    f.acroField.setDefaultAppearance(`/Helv ${size} Tf 0 g`)
    f.setText(wrap(font, size, inner(r).width, lines).join('\n'))
    f.updateAppearances(font)
  }
  for (const box of plan.boxes) {
    const lines = box.lines.map(clean)
    let fit = lines.length
    if (box.spill) {
      // the first page at 7 points takes what it can; the rest goes on to the second page, ahead of what the player wrote there
      const r = form.getTextField(box.field).acroField.getWidgets()[0].getRectangle()
      fit = 0
      while (fit < lines.length && fits(font, 7, r, lines.slice(0, fit + 1))) fit++
      fit = Math.min(lines.length, Math.max(1, fit))
      const after = box.spill.after.map(clean)
      const rest = [...lines.slice(fit), ...(fit < lines.length && after.length ? [''] : []), ...after]
      if (rest.length) setBox(box.spill.field, rest)
    }
    if (fit) setBox(box.field, lines.slice(0, fit))
  }

  for (const [field, picture] of [['CHARACTER IMAGE', images.portrait], ['Faction Symbol Image', images.symbol]] as const) {
    if (!picture) continue
    const frame = form.getFieldMaybe(field)
    if (frame instanceof PDFButton) frame.setImage(picture.png ? await doc.embedPng(picture.bytes) : await doc.embedJpg(picture.bytes))
  }
  if (s.name.trim()) doc.setTitle(clean(s.name.trim()))
  // only the fields written above get new appearances: pdf-lib would redraw every check box it did not touch as a square,
  // where the PDF leaves the printed circle. The copy is on a plain ArrayBuffer, which a Blob takes.
  return new Uint8Array(await doc.save({ updateFieldAppearances: false }))
}
