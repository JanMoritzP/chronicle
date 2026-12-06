import { Check, Lock, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { hasRule, LEVEL_LABEL, useIsGm } from '../lib/access'
import { useStore } from '../store'
import type { AccessLevel, AccessRule, WorldRole } from '../types'
import { alertDialog } from '../lib/dialog'
import { Select } from './Select'
import { DiscoverSetting, FoundPages } from './FoundPages'

/** The server's list of permissions and who has which (server/src/permissions.ts). */
interface PermissionInfo { id: string; group: string; label: string; hint: string; defaults: { editor: boolean; viewer: boolean } }
interface Player { id: string; username: string; role: 'editor' | 'viewer'; readOnlyAccount: boolean; set: Record<string, boolean> }
interface Matrix { list: PermissionInfo[]; roles: { editor: Record<string, boolean>; viewer: Record<string, boolean> }; people: Player[] }

const ROLE_NAME = { editor: 'Players who write', viewer: 'Players with own character and notes' } as const
const roleShort = (r: 'editor' | 'viewer') => (r === 'editor' ? 'Writes' : 'Own character and notes')

/**
 * The GM's page for everything players may do in a world, person by person: what their role is, what they may make (timeline events,
 * maps, folders, pages, quick notes and the rest, with defaults per role), and which folders and pages each of them sees or changes.
 */
export function PermissionsView() {
  const wsId = useStore((s) => s.wsId)
  const gm = useIsGm()
  const world = useStore((s) => s.workspaces.find((w) => w.id === s.wsId))
  const [m, setM] = useState<Matrix | null>(null)
  const [err, setErr] = useState('')
  const load = () => { if (wsId) api.permissions(wsId).then(setM).catch((e) => setErr(e.message)) }
  useEffect(load, [wsId])

  if (!gm) return <div className="view"><h1>Permissions</h1><p className="muted">Only a GM of this world sets what players may do.</p></div>
  if (!wsId || !world) return <div className="view"><h1>Permissions</h1><p className="muted">Open a world first.</p></div>

  const save = async (subject: string, set: Record<string, boolean | null>) => {
    try { await api.setPermissions(wsId, subject, set); load(); await useStore.getState().refresh() } catch (e: any) { alertDialog(e.message) }
  }
  const setRole = async (p: Player, role: WorldRole) => {
    try { await api.setMemberRole(wsId, p.id, role); load(); await useStore.getState().refresh() } catch (e: any) { alertDialog(e.message) }
  }

  return (
    <div className="view perms-view">
      <h1 className="row"><ShieldCheck size={22} /> Permissions</h1>
      <p className="muted perms-lead">
        What each player in “{world.name}” may do. GMs may do everything and are not listed. A person follows the default for their role
        unless you set something for them alone: click a box to go from <i>like their role</i> to <i>allowed</i> to <i>not allowed</i> and back.
      </p>
      <label className="row perms-shared">
        <input type="checkbox" checked={!!world.settings?.sharedOnly}
          onChange={(e) => useStore.getState().setWorldSettings(wsId, { sharedOnly: e.target.checked }).catch((er) => alertDialog(er.message))} />
        Players see only what is shared with them
        <span className="muted">(off: they read every page and folder that is not hidden)</span>
      </label>
      <DiscoverSetting wsId={wsId} />
      {world.settings?.discover && world.settings.discover !== 'off' && <FoundPages wsId={wsId} />}
      {err && <p className="error">{err}</p>}
      {!m && !err && <p className="muted">Loading…</p>}
      {m && (
        <>
          {!m.people.length && <p className="muted">There are no players in this world yet. Invite them in Settings, Worlds, or add them in the admin dashboard. You can set the defaults for each role already.</p>}
          <h2>What they may make</h2>
          <div className="perms-scroll">
            <table className="perms" aria-label="What players may make">
              <thead>
                <tr>
                  <th className="perms-what">Permission</th>
                  <th className="perms-role">{ROLE_NAME.editor}<small>default</small></th>
                  <th className="perms-role">{ROLE_NAME.viewer}<small>default</small></th>
                  {m.people.map((p) => (
                    <th key={p.id} className="perms-person">
                      <span className="ellipsis">{p.username}</span>
                      <Select className="perms-role-pick" value={p.role} title={`What ${p.username} is in this world`} onChange={(v) => setRole(p, v as WorldRole)}>
                        {!p.readOnlyAccount && <option value="gm">GM</option>}
                        {!p.readOnlyAccount && <option value="editor">{roleShort('editor')}</option>}
                        <option value="viewer">{roleShort('viewer')}</option>
                      </Select>
                      {Object.keys(p.set).length > 0 && (
                        <button className="btn sm ghost" title={`Let ${p.username} follow their role again in everything`}
                          onClick={() => save(p.id, Object.fromEntries(Object.keys(p.set).map((k) => [k, null])))}><RotateCcw size={12} /> Like their role</button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups(m.list).map(([group, items]) => (
                  <Fragment key={group}>
                    <tr className="perms-group"><th colSpan={3 + m.people.length}>{group}</th></tr>
                    {items.map((perm) => (
                      <tr key={perm.id}>
                        <th className="perms-what" scope="row"><b>{perm.label}</b><span className="muted">{perm.hint}</span></th>
                        {(['editor', 'viewer'] as const).map((r) => {
                          const on = m.roles[r][perm.id]
                          const changed = on !== perm.defaults[r]
                          return (
                            <td key={r}>
                              <button className={`perm-cell ${on ? 'yes' : 'no'} set`} aria-pressed={on}
                                aria-label={`${ROLE_NAME[r]}: ${perm.label}: ${on ? 'allowed' : 'not allowed'}`}
                                title={changed ? `Changed from the built-in default (${perm.defaults[r] ? 'allowed' : 'not allowed'})` : 'The built-in default'}
                                // back to the built-in default when it matches, so later changes to the defaults reach this world
                                onClick={() => save(r, { [perm.id]: !on === perm.defaults[r] ? null : !on })}>
                                {on ? <Check size={15} /> : <X size={15} />}{changed && <span className="perm-dot" />}
                              </button>
                            </td>
                          )
                        })}
                        {m.people.map((p) => {
                          const own = p.set[perm.id]
                          const on = typeof own === 'boolean' ? own : m.roles[p.role][perm.id]
                          const state = typeof own === 'boolean' ? (own ? 'allowed' : 'not allowed') : `like their role (${on ? 'allowed' : 'not allowed'})`
                          const next = typeof own !== 'boolean' ? true : own ? false : null
                          return (
                            <td key={p.id}>
                              <button className={`perm-cell ${on ? 'yes' : 'no'} ${typeof own === 'boolean' ? 'set' : 'follows'}`}
                                aria-label={`${p.username}: ${perm.label}: ${state}`} title={`${p.username}: ${state}. Click to change.`}
                                onClick={() => save(p.id, { [perm.id]: next })}>
                                {on ? <Check size={15} /> : <X size={15} />}
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted perms-key"><span className="perm-cell yes set"><Check size={13} /></span> allowed for them alone · <span className="perm-cell yes follows"><Check size={13} /></span> like their role · <span className="perm-dot inline" /> a role default you changed</p>
          <h2>What they see</h2>
          <SeesMatrix people={m.people} />
        </>
      )}
    </div>
  )
}

const groups = (list: PermissionInfo[]) => {
  const out: [string, PermissionInfo[]][] = []
  for (const p of list) { const g = out.find(([n]) => n === p.group); if (g) g[1].push(p); else out.push([p.group, [p]]) }
  return out
}

/** Folders (and pages with a setting of their own) against people: who sees and changes what. Same rules as "Who can see this…". */
function SeesMatrix({ people }: { people: Player[] }) {
  const folders = useStore((s) => s.data.folders)
  const pages = useStore((s) => s.data.pages)
  const shared = useStore((s) => !!s.workspaces.find((w) => w.id === s.wsId)?.settings?.sharedOnly)
  const rows = useMemo(() => {
    const out: { kind: 'folder' | 'page'; id: string; name: string; depth: number; rule: AccessRule | null }[] = []
    const walk = (parent: string | null, depth: number) => {
      for (const f of folders.filter((x) => x.parentId === parent).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) {
        out.push({ kind: 'folder', id: f.id, name: f.name, depth, rule: f.access ?? null })
        for (const p of pages.filter((x) => x.folderId === f.id && hasRule(x.access))) out.push({ kind: 'page', id: p.id, name: p.title || 'Untitled', depth: depth + 1, rule: p.access ?? null })
        walk(f.id, depth + 1)
      }
    }
    walk(null, 0)
    for (const p of pages.filter((x) => !x.folderId && hasRule(x.access))) out.push({ kind: 'page', id: p.id, name: p.title || 'Untitled', depth: 0, rule: p.access ?? null })
    return out
  }, [folders, pages])

  const setRule = async (row: (typeof rows)[number], patch: { everyone?: AccessLevel | 'role'; person?: [string, AccessLevel | 'same'] }) => {
    const rule: AccessRule = { ...(row.rule ?? {}) }
    if (patch.everyone !== undefined) { if (patch.everyone === 'role') delete rule.everyone; else rule.everyone = patch.everyone }
    if (patch.person) {
      const people = { ...(rule.people ?? {}) }
      if (patch.person[1] === 'same') delete people[patch.person[0]]; else people[patch.person[0]] = patch.person[1]
      if (Object.keys(people).length) rule.people = people; else delete rule.people
    }
    const next = hasRule(rule) ? rule : null
    try {
      if (row.kind === 'folder') await api.setFolderAccess(row.id, next); else await api.setPageAccess(row.id, next)
      await useStore.getState().refresh()
    } catch (e: any) { alertDialog(e.message) }
  }

  if (!rows.length) return <p className="muted">This world has no folders yet. Pages at the top follow each person’s role{shared ? ' (hidden from players, since they see only what is shared)' : ''}.</p>
  return (
    <>
      <p className="muted perms-lead">
        Each folder hands its setting down to the pages and folders inside, unless they have one of their own. Pages with a setting of their own
        are listed under their folder. Players always see the characters they play and the pages they made. Pages at the top, outside any folder,
        follow each person’s role{shared ? ', which here means only GMs see them' : ''}.
      </p>
      <div className="perms-scroll">
        <table className="perms sees" aria-label="What players see">
          <thead>
            <tr>
              <th className="perms-what">Folder or page</th>
              <th className="perms-role">Everyone</th>
              {people.map((p) => <th key={p.id} className="perms-person"><span className="ellipsis">{p.username}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.kind + row.id}>
                <th className="perms-what" scope="row" style={{ paddingLeft: 10 + row.depth * 16 }}>
                  <span className={row.kind === 'page' ? 'perms-page' : 'perms-folder'}>{row.name}</span>
                  {hasRule(row.rule) && <Lock size={11} className="perms-lock" aria-label="Has its own setting" />}
                </th>
                <td>
                  <Select className="perms-level" value={row.rule?.everyone ?? 'role'} title={`${row.name}: everyone`} onChange={(v) => setRule(row, { everyone: v as AccessLevel | 'role' })}>
                    <option value="role">{row.kind === 'page' ? 'Like its folder' : 'By their role'}</option>
                    <option value="edit">{LEVEL_LABEL.edit}</option>
                    <option value="view">{LEVEL_LABEL.view}</option>
                    <option value="none">Hidden</option>
                  </Select>
                </td>
                {people.map((p) => (
                  <td key={p.id}>
                    <Select className="perms-level" value={row.rule?.people?.[p.id] ?? 'same'} title={`${row.name}: ${p.username}`} onChange={(v) => setRule(row, { person: [p.id, v as AccessLevel | 'same'] })}>
                      <option value="same">Like everyone</option>
                      {!p.readOnlyAccount && <option value="edit">{LEVEL_LABEL.edit}</option>}
                      <option value="view">{LEVEL_LABEL.view}</option>
                      <option value="none">{LEVEL_LABEL.none}</option>
                    </Select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
