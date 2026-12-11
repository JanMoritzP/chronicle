import { Copy, Download, FileUp, FolderUp, Sparkles, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { resolveTemplates } from '../editor/templates'
import { alertDialog } from '../lib/dialog'
import { aiPrompt, jsonInAnswer, pagesTemplate } from '../lib/import/chronicle'
import { FORMAT_LABEL, plan as makePlan, type Plan, type WorldShape } from '../lib/import/formats'
import { resolveTypes } from '../lib/pageTypes'
import { runImport, type ImportResult } from '../lib/import/run'
import { droppedFiles, sourcesFrom } from '../lib/import/sources'
import { useStore } from '../store'

const worldShape = (): WorldShape => {
  const d = useStore.getState().data
  return { types: resolveTypes(d.pageTypes ?? []), templates: resolveTemplates(d.statTemplates ?? []) }
}

/**
 * Brings pages in from other tools: an Obsidian vault, a Notion or Logseq export, LegendKeeper, World Anvil or Roam
 * exports, or any Markdown, HTML or text files. Links between the pages, folders, tags, aliases and pictures come along.
 * Chronicle's own page file (often written by an AI tool from the template offered here) also brings special page
 * types, stat blocks and prepared fights.
 */
export function ImportDialog() {
  const open = useStore((s) => s.importOpen)
  const wsId = useStore((s) => s.wsId)
  const titles = useStore((s) => s.data.pages)
  const folderInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [reading, setReading] = useState(false)
  const [over, setOver] = useState(false)
  const [intoFolder, setIntoFolder] = useState(true)
  const [folderName, setFolderName] = useState('')
  const [skipExisting, setSkipExisting] = useState(true)
  const [progress, setProgress] = useState<{ done: number; total: number; step: string } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [err, setErr] = useState('')
  const [showSkipped, setShowSkipped] = useState(false)
  const [answer, setAnswer] = useState('')
  if (!open) return null

  const close = () => {
    if (progress && !result) return
    useStore.getState().setUi({ importOpen: false })
    setPlan(null); setResult(null); setProgress(null); setErr(''); setShowSkipped(false); setAnswer('')
  }

  const read = async (files: { path: string; blob: Blob }[]) => {
    if (!files.length) return
    setReading(true); setErr(''); setPlan(null)
    try {
      const p = await makePlan(await sourcesFrom(files), worldShape())
      setPlan(p)
      setFolderName(`Imported from ${FORMAT_LABEL[p.format].replace(/ (vault|export|graph|files|pages|page file)$/i, '')}`)
      // a page file says where its pages go itself
      setIntoFolder(p.format !== 'chronicle')
      if (!p.pages.length && !p.encounters.length) setErr(p.skipped[0]?.reason ?? 'No pages were found in these files.')
    } catch (e: any) { setErr(e.message) }
    setReading(false)
  }

  const readAnswer = () => {
    const json = jsonInAnswer(answer)
    if (!json) { setErr('The answer is not readable JSON. Ask the AI tool to answer with the JSON alone, then paste it again.'); return }
    read([{ path: 'answer.json', blob: new Blob([json], { type: 'application/json' }) }])
  }
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt(pagesTemplate(worldShape().types, worldShape().templates)))
      await alertDialog('The request is copied. Paste it into the AI tool and write what you want at its end.', 'Copied')
    } catch {
      await alertDialog('The browser did not allow copying. Download the template instead and give the file to the AI tool.')
    }
  }
  const downloadTemplate = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(pagesTemplate(worldShape().types, worldShape().templates), null, 2)], { type: 'application/json' }))
    a.download = 'chronicle-pages.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  const start = async () => {
    if (!plan || !wsId) return
    setProgress({ done: 0, total: plan.pages.length * 2, step: 'Starting' })
    try {
      setResult(await runImport(wsId, plan, { intoFolder: intoFolder ? folderName.trim() || 'Imported' : null, skipExisting }, (done, total, step) => setProgress({ done, total, step })))
    } catch (e: any) { setErr(e.message); setProgress(null) }
  }

  const taken = new Set(titles.map((p) => p.title.trim().toLowerCase()))
  const clashes = plan ? plan.pages.filter((p) => taken.has(p.title.trim().toLowerCase())).length : 0
  const folders = plan ? new Set(plan.pages.map((p) => p.folder.join('/')).filter(Boolean)).size : 0
  const unknownTypes = plan ? [...new Set(plan.pages.map((p) => p.chronicle?.unknownType).filter((t): t is string => !!t))] : []
  const fights = plan?.encounters.length ?? 0
  const shown = (p: Plan['pages'][number]) => (p.chronicle?.type ? `${p.title} (${p.chronicle.type.name})` : p.title)

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="dialog import-dialog" role="dialog" aria-label="Import pages" style={{ padding: 16, gap: 12 }} onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <b className="row"><Upload size={16} /> Import pages</b>
        {!result && !progress && (
          <>
            <div className="muted" style={{ fontSize: 13 }}>
              Brings in notes from Obsidian, Notion, Logseq, LegendKeeper, World Anvil and Roam, or any Markdown, HTML or text files.
              Choose the folder, or the .zip the other app exported. Links between the pages, folders, tags and pictures come along.
            </div>
            {!(plan && (plan.pages.length || fights)) && (
              <div className="import-ai">
                <b className="row" style={{ gap: 6 }}><Sparkles size={14} /> Pages from an AI tool</b>
                <div className="muted" style={{ fontSize: 13 }}>
                  Copy the request, add what you want at its end (a boss with two henchmen, a village, a quest) and give it to the AI tool.
                  It answers with a Chronicle page file: paste the answer here, or save it as a .json file and drop it below.
                  Monsters come with their stat blocks, ready for the table, and fights with their creatures.
                </div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn sm" onClick={copyPrompt}><Copy size={13} /> Copy for an AI tool</button>
                  <button className="btn sm" onClick={downloadTemplate} title="The empty page file with its instructions, the page types of this world and an example"><Download size={13} /> Download the template</button>
                </div>
                <textarea className="input" rows={3} aria-label="Answer of the AI tool" placeholder='{ "format": "chronicle-pages", "version": 1, "pages": [ … ] }' value={answer} onChange={(e) => setAnswer(e.target.value)} />
                {answer.trim() && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={readAnswer}>Read the answer</button>}
              </div>
            )}
            <div className={`import-drop${over ? ' over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
              onDrop={async (e) => { e.preventDefault(); setOver(false); read(await droppedFiles(e.dataTransfer)) }}>
              <span className="muted">Drop a folder, a .zip or files here, or</span>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn" onClick={() => folderInput.current?.click()}><FolderUp size={14} /> Choose a folder</button>
                <button className="btn" onClick={() => fileInput.current?.click()}><FileUp size={14} /> Choose files or a .zip</button>
              </div>
            </div>
            <input ref={folderInput} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => { read([...(e.target.files ?? [])].map((f) => ({ path: f.webkitRelativePath || f.name, blob: f }))); e.target.value = '' }} />
            <input ref={fileInput} type="file" hidden multiple accept=".zip,.md,.markdown,.txt,.html,.htm,.json,.lk,.csv,.png,.jpg,.jpeg,.gif,.webp,.avif" onChange={(e) => { read([...(e.target.files ?? [])].map((f) => ({ path: f.name, blob: f }))); e.target.value = '' }} />
            {reading && <div className="muted">Reading the files…</div>}
            {plan && (plan.pages.length > 0 || fights > 0) && (
              <>
                <div className="import-found">
                  <b>{FORMAT_LABEL[plan.format]}</b>: {plan.pages.length} {plan.pages.length === 1 ? 'page' : 'pages'}
                  {folders ? ` in ${folders} ${folders === 1 ? 'folder' : 'folders'}` : ''}{plan.pictures.size ? `, ${plan.pictures.size} ${plan.pictures.size === 1 ? 'picture' : 'pictures'}` : ''}{fights ? `, ${fights} prepared ${fights === 1 ? 'fight' : 'fights'}` : ''}.
                  <div className="muted ellipsis" style={{ fontSize: 13 }}>{plan.pages.slice(0, 8).map(shown).join(', ')}{plan.pages.length > 8 ? ', …' : ''}</div>
                  {unknownTypes.length > 0 && <div className="muted" style={{ fontSize: 13 }}>This world has no page type {unknownTypes.map((t) => `“${t}”`).join(', ')}. Those pages become plain pages.</div>}
                </div>
                <label className="row" style={{ gap: 8 }}>
                  <input type="checkbox" checked={intoFolder} onChange={(e) => setIntoFolder(e.target.checked)} /> Put everything in a new folder
                </label>
                {intoFolder && <input className="input" aria-label="Folder name" maxLength={100} value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="Imported from Obsidian" />}
                {clashes > 0 && (
                  <label className="row" style={{ gap: 8 }}>
                    <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} />
                    Leave out the {clashes} {clashes === 1 ? 'page' : 'pages'} whose title this world already has
                  </label>
                )}
              </>
            )}
            {plan && plan.skipped.length > 0 && (
              <div className="muted" style={{ fontSize: 13 }}>
                {plan.skipped.length} {plan.skipped.length === 1 ? 'file is' : 'files are'} left out. <button className="link-btn" onClick={() => setShowSkipped(!showSkipped)}>{showSkipped ? 'Hide' : 'Show which'}</button>
                {showSkipped && <ul className="import-skipped">{plan.skipped.slice(0, 200).map((s) => <li key={s.path}><b>{s.path}</b>: {s.reason}</li>)}</ul>}
              </div>
            )}
          </>
        )}
        {progress && !result && (
          <div>
            <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>{progress.step}… {progress.done} of {progress.total}</div>
            <div className="import-bar"><div style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} /></div>
          </div>
        )}
        {result && (
          <div>
            <p>Made {result.pages} {result.pages === 1 ? 'page' : 'pages'}{result.pictures ? ` with ${result.pictures} ${result.pictures === 1 ? 'picture' : 'pictures'}` : ''}{result.encounters ? ` and ${result.encounters} prepared ${result.encounters === 1 ? 'fight' : 'fights'} (on the table, under Encounters)` : ''}.{result.skippedExisting ? ` Left out ${result.skippedExisting} that the world already had.` : ''}</p>
            {result.failed.length > 0 && (
              <>
                <p className="error">{result.failed.length} could not be imported:</p>
                <ul className="import-skipped">{result.failed.slice(0, 100).map((f, i) => <li key={i}><b>{f.title}</b>: {f.reason}</li>)}</ul>
              </>
            )}
          </div>
        )}
        {err && <div className="error">{err}</div>}
        <div className="row">
          <span className="grow" />
          {result ? <button className="btn primary" onClick={close}>Close</button> : (
            <>
              <button className="btn" onClick={close} disabled={!!progress}>Cancel</button>
              <button className="btn primary" disabled={!(plan?.pages.length || plan?.encounters.length) || !!progress} onClick={start}>Import</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
