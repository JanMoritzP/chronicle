import { speakerNotes } from '../server/src/speaker'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const p = (t: string) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] })
const h = (t: string, level = 3) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: t }] })
const li = (t: string) => ({ type: 'listItem', content: [p(t)] })
const doc = {
  type: 'doc', content: [
    { type: 'aside', attrs: { side: 'right' }, content: [p('Race and class: human'), p('Wants: the bridge rebuilt'), p('Age:')] },
    p('Who they are, in two sentences.'),
    h('Look and voice'), p('Stooped, speaks softly and never finishes a sentence.'),
    h('History'), p('Born in the valley.'),
    h('What they know'), { type: 'bulletList', content: [li('The bridge was burned on purpose.'), li('The miller lies.')] },
    { type: 'callout', attrs: { kind: 'secret' }, content: [p('He burned it himself.')] },
    { type: 'callout', attrs: { kind: 'info' }, content: [p('Not a secret.')] },
  ],
}
const notes = speakerNotes(doc)
check('the quick facts of the side box, the empty ones left out', notes[0]?.heading === 'Quick facts' && notes[0].text === 'Race and class: human\nWants: the bridge rebuilt', JSON.stringify(notes[0]))
check('the voice section', notes.some((n) => n.heading === 'Look and voice' && n.text.startsWith('Stooped')))
check('what they know, as lines', notes.some((n) => n.heading === 'What they know' && n.text === 'The bridge was burned on purpose.\nThe miller lies.'), JSON.stringify(notes.find((n) => n.heading === 'What they know')))
check('the secret box', notes.some((n) => n.heading === 'Secret' && n.text === 'He burned it himself.'))
check('other sections and boxes are left out', !notes.some((n) => /History|Not a secret|valley/.test(n.heading + n.text)))
check('a page with nothing of the kind gives nothing', speakerNotes({ type: 'doc', content: [p('Just a name.')] }).length === 0 && speakerNotes(null).length === 0)
check('long text is cut', speakerNotes({ type: 'doc', content: [h('Voice'), p('x'.repeat(900))] })[0].text.length <= 400)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
