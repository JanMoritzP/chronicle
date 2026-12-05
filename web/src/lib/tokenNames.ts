// Names for copies of a token: a pasted "Goblin 3" becomes the next free number, so a mob is not five of one name.

const split = (name: string) => {
  const m = /^(.*?)\s*(\d+)$/.exec(name.trim())
  return m ? { base: m[1], n: Number(m[2]) } : { base: name.trim(), n: null }
}

/** The next free number after the highest one in use for this name ("Goblin" with "Goblin 2" taken gives "Goblin 3"). */
export function nextName(name: string, taken: string[]): string {
  const base = split(name).base
  if (!base) return name
  const key = base.toLowerCase()
  const used = new Set(taken.map((n) => n.trim().toLowerCase()))
  let n = Math.max(1, ...taken.map(split).filter((x) => x.base.toLowerCase() === key && x.n !== null).map((x) => x.n!)) + 1
  while (used.has(`${key} ${n}`)) n++
  return `${base} ${n}`
}
