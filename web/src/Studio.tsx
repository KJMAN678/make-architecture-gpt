import { lazy, Suspense, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import {
  ArrowRight,
  Boxes,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  Download,
  FileText,
  GitPullRequest,
  ListChecks,
  MessageSquareText,
  PanelTop,
  Save,
  Workflow,
} from 'lucide-react'
import {
  api,
  byKind,
  key,
  labels,
  pending,
  readable,
  title,
  type Change,
  type Doc,
  type Kind,
  type Location,
  type Panel,
  type State,
} from './model'
import { Dialog, type Desk } from './common'
import { Features, Requirements } from './Requirements'
import { Mockups } from './Mockups'
import { Diff, PanelDialog, RequestDialog } from './Panels'

const Diagrams = lazy(() => import('./Diagrams').then((m) => ({ default: m.Diagrams })))
const tabs = { features: FileText, requirement: ListChecks, mockup: PanelTop, graph: Workflow, table: Boxes }
type Props = {
  state: State
  drafts: Record<string, Change>
  setDrafts: Dispatch<SetStateAction<Record<string, Change>>>
  refresh: () => Promise<void>
  inform: Desk['inform']
  connect: () => void
  linked: boolean
}
function clean(d: Doc): Doc {
  return { kind: d.kind, id: d.id, version: d.version, data: d.data }
}
export function Studio({ state, drafts, setDrafts, refresh, inform, connect, linked }: Props) {
  const pid = state.project.id
  const [kind, setKind] = useState<Kind>('features')
  const [positions, setPositions] = useState<Partial<Record<Kind, Location>>>({})
  const [panel, setPanel] = useState<Panel>()
  const [request, setRequest] = useState<{ d: Doc; target: string }>()
  const [pendingDelete, setDelete] = useState<Doc>()
  const [conflictDialog, setConflict] = useState<Doc>()
  const [saving, setSaving] = useState<string>()
  const busy = !!saving
  const saved = (d: Location) => state.docs.find((v) => v.kind === d.kind && v.id === d.id)
  const local = Object.values(drafts).filter((d) => d.projectId === pid)
  const docs = [...state.docs.map((d) => drafts[key(pid, d)] || d), ...local.filter((d) => !saved(d))]
  const view = positions[kind]
  const missing = view && !docs.some((d) => d.kind === kind && d.id === view.id)
  const loc =
    !view || (missing && (kind === 'requirement' || kind === 'mockup'))
      ? ({ kind, id: byKind(docs, kind)[0]?.id ?? '' } as Location)
      : view
  const dirty = (d: Doc) => !!drafts[key(pid, d)]
  function go(k: Kind, id?: string, target?: string) {
    setKind(k)
    setPanel(undefined)
    if (id !== undefined) setPositions((prev) => ({ ...prev, [k]: { kind: k, id, target } }))
  }
  function edit(d: Doc) {
    setDrafts((prev) => ({ ...prev, [key(pid, d)]: { ...clean(d), projectId: pid } }))
  }
  function clear(d: Doc) {
    setDrafts((prev) => {
      const next = { ...prev }
      delete next[key(pid, d)]
      return next
    })
  }
  function discard(d: Doc) {
    if (!confirm('このファイルの未保存の変更を破棄しますか？')) return
    clear(d)
    if (!saved(d)) go(d.kind, byKind(state.docs, d.kind)[0]?.id ?? '')
  }
  // The SSE event for our own save can precede the POST response. Wait for
  // that response before comparing the submitted draft with the new version.
  const conflicts = local.filter((d) => key(pid, d) !== saving && (saved(d)?.version ?? '') !== d.version)
  async function save(d: Doc) {
    if (conflicts.some((c) => c.kind === d.kind && c.id === d.id)) {
      setConflict(d)
      return
    }
    if (busy) return
    setSaving(key(pid, d))
    try {
      const savedDoc = await api<Doc>('save', { projectId: pid, change: clean(d) })
      await refresh()
      setDrafts((prev) => {
        const k = key(pid, d),
          next = { ...prev },
          latest = prev[k]
        if (latest?.data === d.data) delete next[k]
        else if (latest) next[k] = { ...latest, version: savedDoc.version }
        return next
      })
      inform('保存しました')
    } catch (e) {
      inform(readable(e), true)
      await refresh()
    } finally {
      setSaving(undefined)
    }
  }
  async function remove() {
    if (!pendingDelete) return
    try {
      await api('delete', { projectId: pid, change: clean(pendingDelete) })
      clear(pendingDelete)
      await refresh()
      go(
        pendingDelete.kind,
        byKind(state.docs, pendingDelete.kind).find((d) => d.id !== pendingDelete.id)?.id ?? '',
      )
      inform('削除しました')
    } catch (e) {
      inform(readable(e), true)
    } finally {
      setDelete(undefined)
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (document.querySelector('dialog[open]')) return
        const d = local.find((d) => d.kind === kind && d.id === loc.id)
        if (d) save(d)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  const open = state.tickets.filter(pending)
  const counts = {
    checks: state.issues.length + open.filter((t) => t.type === 'finding').length,
    request: open.filter((t) => t.type === 'request').length,
    proposal: open.filter((t) => t.type === 'proposal').length,
  }
  const checks = [
    ...state.issues.filter((i) => i.kind === kind),
    ...open.filter((t) => t.type === 'finding' && t.kind === kind).map((t) => ({ ...t, id: t.docId })),
  ]
  const currentChecks = checks.filter((i) => i.id === loc.id || !loc.id || loc.id === '*' || !i.id)
  const focusedCheck = currentChecks.find((i) => loc.target && i.target === loc.target) ?? currentChecks[0]
  const desk: Desk = {
    state,
    docs,
    loc,
    go,
    edit,
    save,
    discard,
    dirty,
    remove: setDelete,
    panel: setPanel,
    request: (d, target = '') => setRequest({ d, target }),
    inform,
    busy,
  }
  return (
    <main className="studio">
      <nav className="tabbar" aria-label="設計工程">
        <div className="tabs" role="tablist" aria-label="設計タブ">
          {(Object.keys(tabs) as Kind[]).map((k) => {
            const Icon = tabs[k]
            return (
              <button role="tab" aria-selected={kind === k} key={k} onClick={() => go(k)}>
                <Icon />
                {labels[k]}
                {local.some((v) => v.kind === k) && <i title="未保存" />}
              </button>
            )
          })}
        </div>
        <button className="primary compact" onClick={() => setPanel('output')}>
          <Download />
          資料出力
        </button>
      </nav>
      {conflicts.length > 0 && (
        <div className="alertbar">
          <CircleAlert />
          未保存のファイルに別の更新があります{' '}
          <button onClick={() => setConflict(conflicts[0])}>
            差分を確認
            <ArrowRight />
          </button>
        </div>
      )}
      {focusedCheck && (
        <button className="checkbar" onClick={() => setPanel('checks')}>
          <CircleAlert />
          <span>{focusedCheck.text}</span>
          {currentChecks.length > 1 && 'ほか ' + (currentChecks.length - 1) + ' 件'}
          <ChevronRight />
        </button>
      )}
      <div role="tabpanel" aria-label={labels[kind]} className="main-pane">
        {kind === 'features' && <Features desk={desk} linked={linked} connect={connect} />}
        {kind === 'requirement' && <Requirements desk={desk} />}
        {kind === 'mockup' && <Mockups desk={desk} />}
        {(kind === 'graph' || kind === 'table') && (
          <Suspense fallback={<div className="loading">図を準備しています…</div>}>
            <Diagrams key={kind} desk={desk} kind={kind} />
          </Suspense>
        )}
      </div>
      <footer className="statusbar">
        <button onClick={() => setPanel('checks')}>
          <CheckCheck />
          設計チェック<b className={counts.checks ? 'warning' : ''}>{counts.checks}</b>
        </button>
        <button onClick={() => setPanel('request')}>
          <MessageSquareText />
          修正依頼<b>{counts.request}</b>
        </button>
        <button onClick={() => setPanel('proposal')}>
          <GitPullRequest />
          変更提案<b>{counts.proposal}</b>
        </button>
        <div className="spacer" />
        {local.length ? (
          <span className="unsaved">{local.length} 件の未保存</span>
        ) : (
          <span className="all-saved">
            <Save />
            保存済み
          </span>
        )}
      </footer>
      {panel && (
        <PanelDialog
          desk={desk}
          panel={panel}
          drafts={local}
          refresh={refresh}
          close={() => setPanel(undefined)}
        />
      )}
      {request && (
        <RequestDialog
          d={request.d}
          target={request.target}
          desk={desk}
          refresh={refresh}
          close={() => setRequest(undefined)}
        />
      )}
      {pendingDelete && (
        <Dialog heading="設計ファイルを削除" onClose={() => setDelete(undefined)}>
          <p>
            「{title(pendingDelete)}」({pendingDelete.id})
            を削除します。関連する設計の参照先を確認してください。この操作はアプリから取り消せません。
          </p>
          <div className="dialog-actions">
            <button className="secondary" onClick={() => setDelete(undefined)}>
              キャンセル
            </button>
            <button className="delete" onClick={remove}>
              削除する
            </button>
          </div>
        </Dialog>
      )}
      {conflictDialog && (
        <Dialog heading={'変更の競合 · ' + conflictDialog.id} onClose={() => setConflict(undefined)} wide>
          <p>
            保存先の最新内容（赤）と手元の編集（緑）の差分です。「手元の編集を続ける」を選ぶと、次の保存で手元の内容が反映されます。
          </p>
          <Diff before={saved(conflictDialog)?.data} after={conflictDialog.data} />
          <div className="dialog-actions">
            <button
              className="secondary"
              onClick={() => {
                discard(conflictDialog)
                setConflict(undefined)
              }}
            >
              手元の編集を破棄
            </button>
            <button
              className="primary"
              onClick={() => {
                edit({ ...conflictDialog, version: saved(conflictDialog)?.version ?? '' })
                go(conflictDialog.kind, conflictDialog.id)
                setConflict(undefined)
              }}
            >
              手元の編集を続ける
            </button>
          </div>
        </Dialog>
      )}
    </main>
  )
}
