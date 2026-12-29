import { Fragment, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  CornerDownRight,
  Database,
  Hash,
  Heading2,
  List,
  MessageSquarePlus,
  PanelTop,
  Plug,
  Plus,
  Trash2,
  Workflow,
  X,
} from 'lucide-react'
import {
  byKind,
  nextId,
  title,
  type Doc,
  type Graph,
  type Requirement,
  type Section,
  type Spec,
  newScreen,
  newTable,
} from './model'
import { Dialog, Empty, PageTitle, Tools, type Desk } from './common'

export function Features({ desk, connect, linked }: { desk: Desk; connect: () => void; linked: boolean }) {
  const doc = byKind(desk.docs, 'features')[0]
  const editor = useRef<HTMLTextAreaElement>(null),
    lines = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const item = doc?.data.items.find((f) => f.id === desk.loc.target)
    if (item) jump(item.line)
  }, [desk.loc.target, doc?.version])
  if (!doc)
    return <Empty heading="機能一覧を読み込めません" text="architecture/features.md を確認してください。" />
  const { markdown, items } = doc.data
  const groups = markdown
    .split('\n')
    .flatMap((s, i) => (/^##\s+\S/.test(s) ? [{ line: i + 1, name: s.slice(2).trim() }] : []))
  const update = (value: string) => desk.edit({ ...doc, data: { ...doc.data, markdown: value } })
  function insert(prefix: string) {
    const el = editor.current!
    el.focus()
    const pos = markdown.lastIndexOf('\n', Math.max(0, el.selectionStart - 1)) + 1
    const rest = markdown.slice(pos)
    const caret = el.selectionStart + prefix.length
    update(markdown.slice(0, pos) + prefix + rest)
    requestAnimationFrame(() => el.setSelectionRange(caret, caret))
  }
  function jump(line: number) {
    const el = editor.current!
    const offset =
      markdown
        .split('\n')
        .slice(0, line - 1)
        .join('\n').length + (line === 1 ? 0 : 1)
    el.focus()
    el.setSelectionRange(offset, offset)
    el.scrollTop = Math.max(0, (line - 2) * 30)
  }
  const prompt = '機能一覧を読み、不明点を質問してください。合意した内容を USDM に整理して保存してください。'
  return (
    <>
      <PageTitle kind="features">
        <Tools desk={desk} d={doc} allowDelete={false} />
      </PageTitle>
      <div className="feature-layout">
        <section className="editor card">
          <div className="editor-head row">
            <span className="filename">
              <Hash />
              features.md
            </span>
            <div className="spacer" />
            <button className="icon" title="機能見出し" onClick={() => insert('## ')}>
              <Heading2 />
            </button>
            <button className="icon" title="箇条書き" onClick={() => insert('- ')}>
              <List />
            </button>
          </div>
          <div className="editing">
            <div ref={lines} aria-hidden="true">
              {markdown.split('\n').map((_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              aria-label="機能一覧 Markdown"
              ref={editor}
              wrap="off"
              spellCheck={false}
              onScroll={(e) => {
                lines.current!.scrollTop = e.currentTarget.scrollTop
              }}
              value={markdown}
              placeholder={
                '## ユーザー認証\n- メールアドレスでログインしたい\n- パスワードを再設定したい\n\n## 商品管理\n- 商品を検索したい'
              }
              onChange={(e) => update(e.target.value)}
            />
          </div>
          <div className="editor-foot">
            <span>Markdown</span>
            <span>{markdown.length.toLocaleString()} 文字</span>
            <div className="spacer" />
            <kbd>⌘ S</kbd>保存
          </div>
        </section>
        <aside className="outline">
          <section className="card">
            <h3>
              機能の見出し <span className="count">{groups.length}</span>
            </h3>
            {!groups.length && (
              <p className="help">「## 機能名」の下に、実現したいことを箇条書きで入力します。</p>
            )}
            {groups.map((g) => {
              const f = items.find((x) => x.name === g.name) ?? items.find((x) => x.line === g.line)
              const reqs = byKind(desk.docs, 'requirement').filter((r) => r.data.featureId === f?.id)
              return (
                <div key={g.line} className="outline-group">
                  <button onClick={() => jump(g.line)}>
                    <Hash />
                    {g.name}
                    <small>{f?.id}</small>
                  </button>
                  {reqs.map((r) => (
                    <button key={r.id} className="outline-link" onClick={() => desk.go('requirement', r.id)}>
                      <CornerDownRight />
                      {r.data.title}
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )
            })}
          </section>
          <section className="card guide">
            <h3>
              <Plug />
              {linked ? 'Desktop に依頼する' : 'MCP を接続する'}
            </h3>
            {linked ? (
              <>
                <p className="help">機能一覧を保存し、Claude または Codex に以下のように依頼してください。</p>
                <blockquote>{prompt}</blockquote>
                <button
                  className="text-action"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(prompt)
                      desk.inform('依頼文をコピーしました')
                    } catch {
                      desk.inform('テキストを選択してコピーしてください', true)
                    }
                  }}
                >
                  依頼文をコピー
                </button>
              </>
            ) : (
              <>
                <p className="help">
                  このプロジェクトを MCP の操作対象にすると、Desktop から設計の読み書きができます。
                </p>
                <button className="text-action" onClick={connect}>
                  接続設定を開く
                  <ArrowRight />
                </button>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  )
}

const refTypes = {
  screens: { prefix: 'SCR', name: '画面', icon: PanelTop },
  apis: { prefix: 'API', name: 'API', icon: Workflow },
  tables: { prefix: 'TBL', name: 'テーブル', icon: Database },
}
type RefType = keyof typeof refTypes
const types = Object.keys(refTypes) as RefType[]
function Refs({
  spec,
  desk,
  change,
  req,
}: {
  spec: Spec
  desk: Desk
  change: (s: Spec) => void
  req: Doc<'requirement'>
}) {
  const [show, setShow] = useState(false)
  const [group, choose] = useState<RefType>('screens')
  const [value, setValue] = useState('')
  const [error, warn] = useState('')
  const graphs = byKind(desk.docs, 'graph')
  const names = new Map<string, string>()
  for (const g of graphs) for (const n of g.data.nodes) names.set(n.id, n.name)
  for (const d of desk.docs) if (['mockup', 'table'].includes(d.kind)) names.set(d.id, title(d))
  const ids = Array.from(
    new Set([
      ...names.keys(),
      ...byKind(desk.docs, 'requirement').flatMap((d) =>
        d.data.sections.flatMap((s) => s.specs.flatMap((x) => types.flatMap((t) => x[t]))),
      ),
    ]),
  )
  function attach(id: string) {
    id = id.trim().toUpperCase()
    if (!id.startsWith(refTypes[group].prefix + '-') || !/^[A-Z]+-[A-Z0-9_-]+$/.test(id)) {
      warn('ID は ' + refTypes[group].prefix + '-001 の形式で入力してください')
      return
    }
    change({ ...spec, [group]: [...new Set([...spec[group], id])] })
    setShow(false)
    setValue('')
    warn('')
  }
  function navigate(type: RefType, id: string) {
    if (type === 'apis') {
      const found =
        graphs.find((g) => g.id === req.id && g.data.nodes.some((n) => n.id === id)) ??
        graphs.find((g) => g.data.nodes.some((n) => n.id === id))
      if (!found) {
        if (!confirm(id + ' は未作成です。' + req.id + ' の図に API の下書きを追加しますか？')) return
        const graph = graphs.find((g) => g.id === req.id)
        const data: Graph = {
          nodes: [
            ...(graph?.data.nodes ?? []),
            { type: 'api', id, name: '新しいAPI', method: 'GET', path: '/', summary: '' },
          ],
          edges: graph?.data.edges ?? [],
        }
        desk.edit({ kind: 'graph', id: req.id, data, version: graph?.version ?? '' })
      }
      desk.go('graph', found?.id ?? req.id, id)
    } else {
      const kind = type === 'screens' ? 'mockup' : 'table'
      if (!desk.docs.some((d) => d.kind === kind && d.id === id)) {
        if (!confirm(id + ' は未作成です。下書きを作成しますか？')) return
        if (kind === 'mockup') desk.edit(newScreen(id, names.get(id)))
        else desk.edit(newTable(id, names.get(id)))
      }
      desk.go(kind, id, kind === 'table' ? id : undefined)
    }
  }
  return (
    <div className="refs">
      {types.map((k) =>
        spec[k].map((id) => {
          const Icon = refTypes[k].icon
          return (
            <span className={'chip ' + k} key={k + id}>
              <button onClick={() => navigate(k, id)} title={names.get(id) ?? '関連設計を開く'}>
                <Icon />
                {id}
              </button>
              <button
                className="chip-x"
                aria-label={id + ' の参照を解除'}
                onClick={() => change({ ...spec, [k]: spec[k].filter((v) => v !== id) })}
              >
                <X />
              </button>
            </span>
          )
        }),
      )}
      <button title="参照を追加" aria-label="参照を追加" className="icon mini" onClick={() => setShow(true)}>
        <Plus />
      </button>
      {show && (
        <Dialog heading={'関連設計を追加 · ' + spec.id} onClose={() => setShow(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              attach(value)
            }}
          >
            <div className="switch">
              {types.map((t) => (
                <button
                  type="button"
                  key={t}
                  aria-pressed={group === t}
                  onClick={() => {
                    choose(t)
                    setValue('')
                    warn('')
                  }}
                >
                  {refTypes[t].name}
                </button>
              ))}
            </div>
            <div className="ref-options">
              {ids
                .filter((id) => id.startsWith(refTypes[group].prefix + '-') && !spec[group].includes(id))
                .map((id) => (
                  <button type="button" key={id} onClick={() => attach(id)}>
                    {id} {names.get(id)}
                  </button>
                ))}
            </div>
            <label>
              候補の ID
              <input
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={nextId(refTypes[group].prefix, ids)}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="dialog-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => attach(nextId(refTypes[group].prefix, ids))}
              >
                新しい ID を割り当て
              </button>
              <button className="primary" disabled={!value}>
                追加
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
function Text({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (s: string) => void
  placeholder?: string
}) {
  return (
    <textarea
      aria-label={label}
      rows={1}
      value={value}
      placeholder={placeholder ?? label}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export function Requirements({ desk }: { desk: Desk }) {
  const features = byKind(desk.docs, 'features')[0]?.data.items ?? []
  const docs = byKind(desk.docs, 'requirement')
  const current = docs.find((d) => d.id === desk.loc.id) ?? docs[0]
  useEffect(() => {
    if (desk.loc.target)
      document.getElementById('row-' + desk.loc.target)?.scrollIntoView({ block: 'center' })
  }, [desk.loc])
  const allSections = docs.flatMap((d) => d.data.sections)
  function add(featureId = features[0]?.id) {
    if (!featureId) {
      desk.inform('先に機能一覧の見出しを保存してください', true)
      desk.go('features')
      return
    }
    const id = nextId(
      'REQ',
      [...docs, ...byKind(desk.docs, 'graph')].map((d) => d.id),
    )
    const data: Requirement = { featureId, title: '', reason: '', sections: [] }
    desk.edit({ kind: 'requirement', id, version: '', data })
    desk.go('requirement', id)
  }
  const addReq = (
    <button className="secondary" onClick={() => add()}>
      <Plus />
      要求を追加
    </button>
  )
  const header = (
    <PageTitle kind="requirement" count={docs.length}>
      {current && (
        <>
          <Tools desk={desk} d={current} />
          {addReq}
        </>
      )}
    </PageTitle>
  )
  if (!current)
    return (
      <>
        {header}
        <Empty
          heading="要求を整理しましょう"
          text="機能一覧をもとに Desktop で AI と対話するか、ここで最初の要求を作成できます。"
        >
          {features.length ? (
            addReq
          ) : (
            <button className="primary" onClick={() => desk.go('features')}>
              機能一覧へ
              <ArrowRight />
            </button>
          )}
        </Empty>
      </>
    )
  const r = current.data
  const update = (patch: Partial<Requirement>) => desk.edit({ ...current, data: { ...r, ...patch } })
  const setSection = (index: number, patch: Partial<Section>) =>
    update({ sections: r.sections.map((v, i) => (i === index ? { ...v, ...patch } : v)) })
  const addSection = () =>
    update({
      sections: [
        ...r.sections,
        {
          id: nextId(
            'SUB',
            allSections.map((s) => s.id),
          ),
          title: '',
          reason: '',
          specs: [],
        },
      ],
    })
  function actions(id: string, remove?: () => void) {
    return (
      <div className="row tiny">
        <button
          className="icon"
          title="この行の修正依頼"
          aria-label={id + ' の修正依頼'}
          disabled={!current.version}
          onClick={() => desk.request(current, id)}
        >
          <MessageSquarePlus />
        </button>
        {remove && (
          <button className="icon danger" title="行を削除" aria-label={id + ' の行を削除'} onClick={remove}>
            <Trash2 />
          </button>
        )}
      </div>
    )
  }
  const groupList = features.map((f) => ({
    id: f.id,
    name: f.name,
    reqs: docs.filter((d) => d.data.featureId === f.id),
  }))
  const missing = docs.filter((d) => !features.some((f) => f.id === d.data.featureId))
  if (missing.length) groupList.push({ id: '', name: '未分類', reqs: missing })
  return (
    <>
      {header}
      <div className="split card">
        <aside className="doc-list">
          {groupList.map((f) => (
            <Fragment key={f.id}>
              <h4>
                {f.name}
                {f.id && (
                  <button className="icon" aria-label={f.name + ' に要求を追加'} onClick={() => add(f.id)}>
                    <Plus />
                  </button>
                )}
              </h4>
              {f.reqs.map((d) => (
                <button
                  className={current.id === d.id ? 'current' : ''}
                  key={d.id}
                  onClick={() => desk.go('requirement', d.id)}
                >
                  <span>
                    <small>
                      {d.id}
                      {desk.dirty(d) ? ' •' : ''}
                    </small>
                    {d.data.title || '無題の要求'}
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </Fragment>
          ))}
        </aside>
        <div className="sheet">
          <div className="sheet-toolbar">
            <b>USDM</b>
            <span>/</span>
            <select
              value={r.featureId}
              aria-label="所属する機能"
              onChange={(e) => update({ featureId: e.target.value })}
            >
              {!features.some((f) => f.id === r.featureId) && <option value={r.featureId}>未分類</option>}
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="spacer" />
            <button className="text-action" onClick={() => desk.go('graph', current.id)}>
              <Workflow />
              要件定義へ
            </button>
          </div>
          <table className="usdm">
            <thead>
              <tr>
                <th>分類</th>
                <th>ID</th>
                <th>内容・理由</th>
                <th>関連設計</th>
                <th>
                  <span className="visually-hidden">操作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                className={'req-row ' + (desk.loc.target === current.id ? 'focused' : '')}
                id={'row-' + current.id}
              >
                <td>要求</td>
                <td>{current.id}</td>
                <td colSpan={2}>
                  <Text label="要求名" value={r.title} onChange={(title) => update({ title })} />
                  <Text label="要求の理由" value={r.reason} onChange={(reason) => update({ reason })} />
                </td>
                <td>{actions(current.id)}</td>
              </tr>
              {r.sections.map((section, i) => (
                <Fragment key={section.id}>
                  <tr
                    className={'section-row ' + (desk.loc.target === section.id ? 'focused' : '')}
                    id={'row-' + section.id}
                  >
                    <td>下位要求</td>
                    <td>{section.id}</td>
                    <td colSpan={2}>
                      <Text
                        label="下位要求名"
                        value={section.title}
                        onChange={(title) => setSection(i, { title })}
                      />
                      <Text
                        label="下位要求の理由"
                        value={section.reason}
                        onChange={(reason) => setSection(i, { reason })}
                      />
                    </td>
                    <td>
                      {actions(section.id, () => {
                        if (!section.specs.length || confirm('配下の仕様も削除しますか？'))
                          update({ sections: r.sections.filter((_, idx) => i !== idx) })
                      })}
                    </td>
                  </tr>
                  {section.specs.map((sp, j) => {
                    const replace = (next: Spec) =>
                      setSection(i, { specs: section.specs.map((v, k) => (k === j ? next : v)) })
                    return (
                      <tr
                        className={desk.loc.target === sp.id ? 'focused' : ''}
                        id={'row-' + sp.id}
                        key={sp.id}
                      >
                        <td>仕様</td>
                        <td>{sp.id}</td>
                        <td>
                          <Text
                            label="仕様の内容"
                            value={sp.text}
                            onChange={(text) => replace({ ...sp, text })}
                          />
                        </td>
                        <td>
                          <Refs desk={desk} req={current} spec={sp} change={replace} />
                        </td>
                        <td>
                          {actions(sp.id, () =>
                            setSection(i, { specs: section.specs.filter((_, k) => j !== k) }),
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="append-row">
                    <td colSpan={5}>
                      <button
                        onClick={() =>
                          setSection(i, {
                            specs: [
                              ...section.specs,
                              {
                                id: nextId(
                                  'SPEC',
                                  allSections.flatMap((s) => s.specs.map((v) => v.id)),
                                ),
                                text: '',
                                screens: [],
                                apis: [],
                                tables: [],
                              },
                            ],
                          })
                        }
                      >
                        <Plus />
                        仕様を追加
                      </button>
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          <button className="add-row" onClick={addSection}>
            <Plus />
            下位要求を追加
          </button>
        </div>
      </div>
    </>
  )
}
