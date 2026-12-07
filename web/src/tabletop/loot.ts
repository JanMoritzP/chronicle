// What the GM hands a character, written as they would say it: "Longsword, 3 arrows, a potion of healing, 12 gp".
// Things are split at commas, semicolons and new lines; a number in front (or "x3" behind) is how many; "12 gp" are coins. Pure.

export type Coin = 'cp' | 'sp' | 'ep' | 'gp' | 'pp'
export interface Loot { items: { name: string; qty: number }[]; coins: Partial<Record<Coin, number>> }

const COIN_WORDS: Record<string, Coin> = {
  cp: 'cp', copper: 'cp', sp: 'sp', silver: 'sp', ep: 'ep', electrum: 'ep', gp: 'gp', gold: 'gp', pp: 'pp', platinum: 'pp',
}

export function parseLoot(text: string): Loot {
  const out: Loot = { items: [], coins: {} }
  for (const raw of text.split(/[,;\n]+/)) {
    const part = raw.trim().replace(/\s+/g, ' ')
    if (!part) continue
    const coin = /^(\d{1,8}) ?(cp|sp|ep|gp|pp|copper|silver|electrum|gold|platinum)(?: (?:pieces?|coins?))?$/i.exec(part)
    if (coin) {
      const k = COIN_WORDS[coin[2].toLowerCase()]
      out.coins[k] = (out.coins[k] ?? 0) + Number(coin[1])
      continue
    }
    let qty = 1
    let name = part
    const front = /^(\d{1,5}) ?(?:x |× )?(.+)$/i.exec(name)
    const back = /^(.+?) ?(?:x|×) ?(\d{1,5})$/i.exec(name)
    if (front) { qty = Number(front[1]); name = front[2] }
    else if (back) { qty = Number(back[2]); name = back[1] }
    else name = name.replace(/^(?:an?|the) /i, '')
    name = name.trim().slice(0, 120)
    if (!name || qty < 1) continue
    const same = out.items.find((i) => i.name.toLowerCase() === name.toLowerCase())
    if (same) same.qty += qty
    else out.items.push({ name: name[0].toUpperCase() + name.slice(1), qty })
  }
  out.items = out.items.slice(0, 50)
  return out
}
