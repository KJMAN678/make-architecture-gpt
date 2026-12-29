import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowUpRight, Check, ChevronRight, MessageSquarePlus, Save, Trash2, Undo2, X } from 'lucide-react'
import { labels, related, title, type Doc, type Kind, type Location, type Panel, type State } from './model'

export type Desk = {
  state: State
  docs: Doc[]
  loc: Location
  go: (kind: Kind, id?: string, target?: string) => void
  edit: <K extends Kind>(d: Doc<K>) => void
  save: (d: Doc) => Promise<void>
  discard: (d: Doc) => void
  remove: (d: Doc) => void
  dirty: (d: Doc) => boolean
  panel: (key: Panel) => void
  request: (d: Doc, target?: string) => void
  inform: (text: string, bad?: boolean) => void
  busy: boolean
}

export function Dialog({
  heading,
  children,
  onClose,
  wide = false,
}: {
  heading: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section>
        <header className="dialog-heading">
          <h2>{heading}</h2>
          <button aria-label="閉じる" onClick={onClose} className="icon">
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}
export function Empty({ heading, text, children }: { heading: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-stack">
        <span />
        <span />
        <span />
      </div>
      <h2>{heading}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}
export function Tools({
  desk,
  d,
  allowDelete = true,
  target = desk.loc.target,
}: {
  desk: Desk
  d: Doc
  allowDelete?: boolean
  target?: string
}) {
  const dirty = desk.dirty(d)
  return (
    <div className="row tools">
      {allowDelete && d.version && (
        <button title="削除" aria-label="削除" className="icon danger" onClick={() => desk.remove(d)}>
          <Trash2 />
        </button>
      )}
      {dirty && (
        <button className="icon" title="変更を破棄" aria-label="変更を破棄" onClick={() => desk.discard(d)}>
          <Undo2 />
        </button>
      )}
      <button
        type="button"
        disabled={!d.version}
        className="secondary"
        title={target ? target + ' の修正依頼' : 'ファイル全体の修正依頼'}
        onClick={() => desk.request(d, target)}
      >
        <MessageSquarePlus />
        修正依頼
      </button>
      <button
        type="button"
        className={dirty ? 'primary' : 'saved'}
        onClick={() => desk.save(d)}
        disabled={!dirty || desk.busy}
      >
        {dirty ? (
          <>
            <Save />
            保存
          </>
        ) : (
          <>
            <Check />
            保存済み
          </>
        )}
      </button>
    </div>
  )
}

export function References({ desk, id }: { desk: Desk; id: string }) {
  const refs = related(desk.docs, id)
  return (
    <div className="references">
      <h4>
        関連する仕様 <span>{refs.length}</span>
      </h4>
      {refs.length === 0 && <p className="muted small">紐づく仕様はありません</p>}
      {refs.map(({ req, spec }) => (
        <button key={req.id + '-' + spec.id} onClick={() => desk.go('requirement', req.id, spec.id)}>
          <span>
            <small>
              {req.id} · {spec.id}
            </small>
            {spec.text}
          </span>
          <ArrowUpRight />
        </button>
      ))}
    </div>
  )
}
export function DocList({
  docs,
  desk,
  selected,
  heading,
  children,
}: {
  docs: Doc[]
  desk: Desk
  selected?: string
  heading: string
  children?: ReactNode
}) {
  return (
    <aside className="doc-list">
      <h4>
        {heading}
        <span>{docs.length}</span>
      </h4>
      {docs.map((d) => (
        <button
          key={d.id}
          className={d.id === selected ? 'current' : ''}
          onClick={() => desk.go(d.kind, d.id)}
        >
          <span>
            <small>
              {d.id}
              {desk.dirty(d) ? ' •' : ''}
            </small>
            {title(d) || '無題'}
          </span>
          <ChevronRight />
        </button>
      ))}
      {children}
    </aside>
  )
}
export function PageTitle({ kind, count, children }: { kind: Kind; count?: number; children?: ReactNode }) {
  return (
    <div className="page-title">
      <h1>
        {labels[kind]}
        {count != null && <span className="count">{count}</span>}
      </h1>
      <div className="row actions">{children}</div>
    </div>
  )
}

export function AddDesign({
  name,
  candidates,
  add,
  close,
}: {
  name: string
  candidates: Map<string, string>
  add: (id?: string) => void
  close: () => void
}) {
  return (
    <Dialog heading={name + 'を追加'} onClose={close}>
      <div className="stack">
        <p className="help">要求や要件定義にある候補を選び、同じ ID を引き継げます。</p>
        {[...candidates.entries()].map(([id, label]) => (
          <button className="secondary" key={id} onClick={() => add(id)}>
            {id} {label}
          </button>
        ))}
        <button className="primary" onClick={() => add()}>
          別の{name}を新規作成
        </button>
      </div>
    </Dialog>
  )
}
