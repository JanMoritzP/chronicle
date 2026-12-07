import fs from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { requireOwner, requireUser } from '../auth.js'
import { config } from '../config.js'

// The blank, fillable 5e character sheet that "Export as PDF" fills in. It is the publisher's document, so Chronicle does not ship it:
// the owner of the server uploads a copy once. One for the whole server, kept in the data directory beside the database.

const MAX = 10 * 1024 * 1024
export const sheetPdfFile = () => path.join(config.dataDir, 'character-sheet.pdf')

export async function sheetPdfRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: MAX }, (_req, body, done) => done(null, body))

  app.get('/api/sheet-pdf/status', { preHandler: requireUser }, async () => {
    const st = fs.statSync(sheetPdfFile(), { throwIfNoEntry: false })
    return st ? { uploaded: true, size: st.size, at: st.mtimeMs } : { uploaded: false }
  })

  app.get('/api/sheet-pdf', { preHandler: requireUser }, async (_req, reply) => {
    if (!fs.existsSync(sheetPdfFile())) return reply.code(404).send({ error: 'No blank character sheet has been added to this server' })
    // a download, never shown in the browser at this address
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="character-sheet.pdf"')
      .header('Cache-Control', 'no-cache')
      .send(fs.createReadStream(sheetPdfFile()))
  })

  app.put('/api/sheet-pdf', { preHandler: requireOwner, bodyLimit: MAX }, async (req, reply) => {
    const bytes = req.body
    if (!Buffer.isBuffer(bytes) || !bytes.length) return reply.code(400).send({ error: 'Send the PDF itself as the request body, with content type application/pdf' })
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return reply.code(415).send({ error: 'That file is not a PDF' })
    // written beside it first, so a failed write never leaves half a file in its place
    const tmp = `${sheetPdfFile()}.tmp`
    fs.writeFileSync(tmp, bytes)
    fs.renameSync(tmp, sheetPdfFile())
    return { uploaded: true, size: bytes.length, at: fs.statSync(sheetPdfFile()).mtimeMs }
  })

  app.delete('/api/sheet-pdf', { preHandler: requireOwner }, async () => {
    fs.rmSync(sheetPdfFile(), { force: true })
    return { uploaded: false }
  })
}
