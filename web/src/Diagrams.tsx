import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, Link2, MessageSquarePlus, Plus, Trash2, X } from 'lucide-react'
import {
  byKind,
  candidatesFor,
  newTable,
  nextId,
  prefixes,
  typeNames,
  blankColumn,
  type Column,
  type Doc,
  type ElementType,
  type ElementNode,
  type Graph,
  type Link,
  type Table,
} from './model'
import { AddDesign, Dialog, Empty, PageTitle, References, Tools, type Desk } from './common'
import { Canvas, nodeIcons, type DrawingNode, type Wire } from './Canvas'

type Props = { desk: Desk }
const types = Object.keys(prefixes) as ElementType[]

export function Diagrams({ kind, desk }: Props & { kind: 'table' | 'graph' }) {
  return kind === 'table' ? <ER desk={desk} /> : <Robustness desk={desk} />
}

function Robustness({ desk }: Props) {
  const reqs = byKind(desk.docs, 'requirement')
  const graphs = byKind(desk.docs, 'graph')
  const all = desk.loc.id === '*'
  const id = all ? '' : desk.loc.id || reqs[0]?.id || graphs[0]?.id
  const req = reqs.find((d) => d.id === id)
  const d = graphs.find((doc) => doc.id === id)
  const [visible, setVisible] = useState(types)
  const [selected, select] = useState(desk.loc.target ?? '')
  const [edge, setEdge] = useState(-1)
  const [adding, setAdding] = useState<ElementType>()
  function focus(node: string) {
    select(node)
    setEdge(-1)
  }
  useEffect(() => {
    focus(desk.loc.target ?? '')
    setVisible(types)
  }, [desk.loc.id, desk.loc.target])
  const source = all ? graphs : d ? [d] : []
  const combined = Array.from(
    new Map(source.flatMap((g) => g.data.nodes.map((n) => [n.id, n] as const))).values(),
  )
  const shown = combined.filter((n) => visible.includes(n.type))
  const nodes = shown.map((item) => ({ item: all ? { ...item, position: undefined } : item }))
  const ids = shown.map((n) => n.id)
  const edges = source.flatMap((g) => g.data.edges)
  const wires = edges
    .map((e, i) => ({ ...e, index: i }))
    .filter((e) => ids.includes(e.from) && ids.includes(e.to))
  const node = combined.find((n) => n.id === selected)
  const route = edges[edge]
  function update(patch: Partial<Graph>) {
    if (d && !all) desk.edit({ ...d, data: { ...d.data, ...patch } })
  }
  function change(name: string, patch: Partial<ElementNode>) {
    if (d) update({ nodes: d.data.nodes.map((n) => (n.id === name ? { ...n, ...patch } : n)) })
  }
  function create() {
    const data: Graph = { nodes: [], edges: [] }
    desk.edit({ kind: 'graph', id, version: '', data })
    desk.go('graph', id)
  }
  function connect(from: string, to: string) {
    if (!d) return
    update({ edges: [...edges, { from, to, label: '' }] })
    select('')
    setEdge(edges.length)
  }
  function changeEdge(patch: Partial<Link>) {
    update({ edges: edges.map((e, i) => (i === edge ? { ...e, ...patch } : e)) })
  }
  function addNode(n: ElementNode) {
    if (!d) return
    update({ nodes: [...d.data.nodes, n] })
    focus(n.id)
    setAdding(undefined)
    if (!visible.includes(n.type)) setVisible([...visible, n.type])
  }
  const scope = (
    <select
      className="scope"
      aria-label="図の表示範囲"
      value={all ? '*' : (id ?? '*')}
      onChange={(e) => desk.go('graph', e.target.value)}
    >
      <option value="*">プロジェクト全体</option>
      {reqs.map((r) => (
        <option key={r.id} value={r.id}>
          {r.id}　{r.data.title}
        </option>
      ))}
      {graphs
        .filter((g) => !reqs.some((r) => r.id === g.id))
        .map((g) => (
          <option key={g.id} value={g.id}>
            {g.id} （要求なし）
          </option>
        ))}
    </select>
  )
  const header = (
    <PageTitle kind="graph">
      {scope}
      {d && <Tools desk={desk} d={d} target={node?.id ?? (route ? route.from + ' → ' + route.to : '')} />}
    </PageTitle>
  )
  if (!reqs.length && !graphs.length)
    return (
      <>
        {header}
        <Empty
          heading="ロバストネス図を作成"
          text="最上位の要求ごとに、利用者の操作と必要な処理を整理します。"
        >
          <button className="primary" onClick={() => desk.go('requirement')}>
            要求整理へ
            <ChevronRight />
          </button>
        </Empty>
      </>
    )
  if (!all && !d)
    return (
      <>
        {header}
        <Empty
          heading={req?.data.title ?? '要求を選択'}
          text="Desktop で操作の流れを確認し、図の生成を依頼できます。"
        >
          <button className="primary" onClick={create}>
            <Plus />
            空の図を作成
          </button>
        </Empty>
      </>
    )
  return (
    <>
      {header}
      <div className="diagram-card card">
        <div className="graphtools">
          {types.map((k) => {
            const Icon = nodeIcons[k]
            return (
              <button
                key={k}
                aria-pressed={visible.includes(k)}
                onClick={() =>
                  setVisible(visible.includes(k) ? visible.filter((v) => v !== k) : [...visible, k])
                }
                className={'filter ' + k}
              >
                <Icon />
                {typeNames[k]}
              </button>
            )
          })}
          <div className="spacer" />
          {d && (
            <>
              <button
                className="secondary compact"
                disabled={!ids.length}
                onClick={() => connect(ids[0], ids[1] ?? ids[0])}
              >
                <Link2 />
                接続
              </button>
              <button className="primary compact" onClick={() => setAdding('actor')}>
                <Plus />
                要素を追加
              </button>
            </>
          )}
        </div>
        <div className="diagram-content">
          <Canvas
            key={all ? 'all' : id}
            nodes={nodes}
            wires={wires}
            focus={selected}
            edge={edge}
            readOnly={all}
            onNode={focus}
            onEdge={(i) => {
              select('')
              setEdge(i)
            }}
            onConnect={connect}
            onMove={(id, position) => change(id, { position })}
          />
          {!nodes.length && (
            <div className="canvas-note">
              {combined.length
                ? '表示する要素を選んでください'
                : all
                  ? '要求ごとに図を作成してください'
                  : '「要素を追加」から図を作成します'}
            </div>
          )}
          {(node || route) && (
            <aside className="inspector">
              <h3>
                {node?.id || '接続の編集'}
                <button className="icon" aria-label="詳細を閉じる" onClick={() => focus('')}>
                  <X />
                </button>
              </h3>
              {node && (
                <>
                  <p className="muted small">{typeNames[node.type]}</p>
                  <label>
                    名称
                    <input
                      value={node.name}
                      disabled={all}
                      onChange={(e) => change(node.id, { name: e.target.value })}
                    />
                  </label>
                  {node.type === 'api' && (
                    <>
                      <label>
                        メソッド
                        <select
                          value={node.method ?? ''}
                          disabled={all}
                          onChange={(e) => change(node.id, { method: e.target.value })}
                        >
                          {['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        パス
                        <input
                          disabled={all}
                          value={node.path ?? ''}
                          placeholder="/login"
                          onChange={(e) => change(node.id, { path: e.target.value })}
                        />
                      </label>
                      <label>
                        概要
                        <textarea
                          rows={3}
                          disabled={all}
                          value={node.summary ?? ''}
                          onChange={(e) => change(node.id, { summary: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                  {node.type === 'screen' &&
                    desk.docs.some((v) => v.kind === 'mockup' && v.id === node.id) && (
                      <button className="text-action" onClick={() => desk.go('mockup', node.id)}>
                        画面モックへ
                        <ArrowUpRight />
                      </button>
                    )}
                  {node.type === 'table' && (
                    <button className="text-action" onClick={() => desk.go('table', node.id, node.id)}>
                      テーブル設計へ
                      <ArrowUpRight />
                    </button>
                  )}
                  {d && (
                    <button
                      className="text-action danger"
                      onClick={() => {
                        update({
                          nodes: combined.filter((n) => n.id !== node.id),
                          edges: edges.filter((e) => e.from !== node.id && e.to !== node.id),
                        })
                        focus('')
                      }}
                    >
                      <Trash2 />
                      要素と接続を削除
                    </button>
                  )}
                  <References desk={desk} id={node.id} />
                </>
              )}
              {route && (
                <>
                  {(['from', 'to'] as const).map((key) => (
                    <label key={key}>
                      {key === 'from' ? '接続元' : '接続先'}
                      <select
                        value={route[key]}
                        disabled={all}
                        onChange={(e) => changeEdge({ [key]: e.target.value })}
                      >
                        {combined.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.id} {n.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label>
                    ラベル
                    <input
                      value={route.label}
                      disabled={all}
                      onChange={(e) => changeEdge({ label: e.target.value })}
                    />
                  </label>
                  {d && (
                    <button
                      className="text-action danger"
                      onClick={() => {
                        update({ edges: edges.filter((_, i) => i !== edge) })
                        focus('')
                      }}
                    >
                      <Trash2 />
                      接続を削除
                    </button>
                  )}
                </>
              )}
              {all && (
                <>
                  <h4>要求別の図で編集</h4>
                  {graphs
                    .filter((g) =>
                      node ? g.data.nodes.some((v) => v.id === node.id) : g.data.edges.includes(route),
                    )
                    .map((g) => (
                      <button
                        key={g.id}
                        className="text-action"
                        onClick={() => desk.go('graph', g.id, node?.id)}
                      >
                        {g.id}
                        <ChevronRight />
                      </button>
                    ))}
                </>
              )}
            </aside>
          )}
        </div>
        <div className="canvas-caption">
          {all
            ? '全体表示 · 要求別の図に切り替えると編集できます'
            : 'ロバストネス図 · 要素や接続を選択して編集'}
          <span>
            {nodes.length} 要素　{wires.length} 接続
          </span>
        </div>
      </div>
      {adding && d && (
        <AddNode desk={desk} graph={d} initial={adding} add={addNode} close={() => setAdding(undefined)} />
      )}
    </>
  )
}

function AddNode({
  desk,
  graph,
  initial,
  add,
  close,
}: Props & { graph: Doc<'graph'>; initial: ElementType; add: (n: ElementNode) => void; close: () => void }) {
  const [type, setType] = useState(initial)
  const [name, setName] = useState('')
  const [choice, setChoice] = useState('')
  const definitions = new Map<string, ElementNode>()
  const previous = byKind(desk.docs, 'graph').flatMap((g) => g.data.nodes)
  for (const d of byKind(desk.docs, 'requirement'))
    for (const s of d.data.sections)
      for (const spec of s.specs) {
        for (const id of spec.screens) definitions.set(id, { type: 'screen', id, name: '' })
        for (const id of spec.tables) definitions.set(id, { type: 'table', id, name: '' })
        for (const id of spec.apis) definitions.set(id, { type: 'api', id, name: '' })
      }
  for (const m of byKind(desk.docs, 'mockup'))
    definitions.set(m.id, { id: m.id, type: 'screen', name: m.data.title })
  for (const t of byKind(desk.docs, 'table'))
    definitions.set(t.id, { id: t.id, type: 'table', name: t.data.name })
  for (const n of previous) definitions.set(n.id, { ...n, position: undefined })
  const options = [...definitions.values()].filter(
    (n) => n.type === type && !graph.data.nodes.some((v) => v.id === n.id),
  )
  const id = choice || nextId(prefixes[type], Array.from(definitions.keys()))
  const found = definitions.get(id)
  return (
    <Dialog heading="要素を追加" onClose={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          add({ ...found, id, type, name: found?.name || name.trim() })
        }}
      >
        <label>
          種類
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as ElementType)
              setChoice('')
            }}
          >
            {types.map((k) => (
              <option key={k} value={k}>
                {typeNames[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          設計 ID
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">新規 · {nextId(prefixes[type], [...definitions.keys()])}</option>
            {options.map((n) => (
              <option key={n.id} value={n.id}>
                {n.id} {n.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          名称
          <input
            required
            value={found?.name || name}
            readOnly={!!found?.name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="primary" disabled={!found?.name && !name.trim()}>
          追加する
        </button>
      </form>
    </Dialog>
  )
}

function ER({ desk }: Props) {
  const tables = byKind(desk.docs, 'table')
  const d = tables.find((t) => t.id === desk.loc.id)
  const [col, setCol] = useState('')
  const [drawer, show] = useState(Boolean(desk.loc.target))
  useEffect(() => {
    setCol(desk.loc.target ?? '')
    if (desk.loc.target) show(true)
  }, [desk.loc.id, desk.loc.target])
  const nodes: DrawingNode[] = tables.map((t) => ({
    item: { id: t.id, type: 'table', name: t.data.name, position: t.data.position },
    table: t.data,
  }))
  const relations = tables.flatMap((t) =>
    t.data.columns
      .filter((c) => c.refTable && tables.some((v) => v.id === c.refTable))
      .map((c) => ({ table: t.id, column: c })),
  )
  const wires: Wire[] = relations.map(({ table, column }, index) => ({
    index,
    from: column.refTable!,
    to: table,
    label: column.cardinality ?? '1:N',
  }))
  const candidates = candidatesFor(desk.docs, 'table')
  const [addPopup, setAdd] = useState(false)
  const missing = desk.loc.id && !d ? desk.loc.id : ''
  function focus(id: string, column?: string) {
    if (!id) {
      show(false)
      setCol('')
      return
    }
    desk.go('table', id, column)
    show(true)
    setCol(column ?? '')
  }
  function add(known?: string) {
    const id = known || nextId('TBL', [...tables.map((t) => t.id), ...candidates.keys()])
    const t = newTable(id, candidates.get(id) || undefined)
    desk.edit(t)
    focus(id)
    setAdd(false)
  }
  function patch(table: Doc<'table'>, change: Partial<Table>) {
    desk.edit({ ...table, data: { ...table.data, ...change } })
  }
  function addColumn(table: Doc<'table'>, parent?: Doc<'table'>) {
    const column = blankColumn(
      nextId(
        'COL',
        table.data.columns.map((c) => c.id),
      ),
    )
    if (parent) {
      const pk = parent.data.columns.find((c) => c.pk) ?? parent.data.columns[0]
      if (!pk) {
        desk.inform('参照元のテーブルにカラムを追加してください', true)
        return
      }
      Object.assign(column, {
        refTable: parent.id,
        refColumn: pk.id,
        cardinality: '1:N',
        name: pk.name,
        type: pk.type,
        required: true,
      })
    }
    patch(table, { columns: [...table.data.columns, column] })
    focus(table.id, column.id)
  }
  function connect(from: string, to: string) {
    const child = tables.find((t) => t.id === to),
      parent = tables.find((t) => t.id === from)
    if (child && parent) addColumn(child, parent)
  }
  const button = (
    <button className="secondary" onClick={() => (candidates.size ? setAdd(true) : add())}>
      <Plus />
      テーブルを追加
    </button>
  )
  return (
    <>
      <PageTitle kind="table" count={tables.length}>
        {!!tables.length && (
          <select aria-label="テーブルを選択" value={d?.id ?? ''} onChange={(e) => focus(e.target.value)}>
            {!d && <option value="">テーブルを選択</option>}
            {tables.map((t) => (
              <option value={t.id} key={t.id}>
                {t.data.name} {desk.dirty(t) ? '•' : ''}
              </option>
            ))}
          </select>
        )}
        {d && <Tools desk={desk} d={d} target={drawer ? col || d.id : ''} />}
        {!!tables.length && button}
      </PageTitle>
      {!tables.length ? (
        <Empty
          heading="論理 ER図を作成"
          text="要件定義で洗い出したテーブルをもとに、日本語の論理名で設計します。"
        >
          {button}
        </Empty>
      ) : (
        <div className="card diagram-card">
          <div className="graphtools">
            <b>論理 ER図</b>
            <span className="subtle">PK 主キー　FK 外部キー　UK 一意　* 必須</span>
            <div className="spacer" />
            {missing && (
              <button className="text-action" onClick={() => add(missing)}>
                <Plus />
                {missing} を作成
              </button>
            )}
            {d && (
              <button className="secondary compact" onClick={() => focus(d.id)}>
                {d.id} を編集
              </button>
            )}
          </div>
          <div className="diagram-content">
            <Canvas
              nodes={nodes}
              wires={wires}
              focus={d && drawer ? d.id : ''}
              edge={relations.findIndex((r) => r.table === d?.id && r.column.id === col)}
              onNode={(id) => focus(id)}
              onEdge={(i) => focus(relations[i].table, relations[i].column.id)}
              onConnect={connect}
              onMove={(id, position) => {
                const t = tables.find((t) => t.id === id)
                if (t) {
                  patch(t, { position })
                  desk.go('table', id)
                }
              }}
            />
            {drawer && d && (
              <aside className="inspector table-inspector" key={d.id}>
                <h3>
                  {d.id}
                  <button className="icon" aria-label="詳細を閉じる" onClick={() => show(false)}>
                    <X />
                  </button>
                </h3>
                <label>
                  テーブル論理名
                  <input value={d.data.name} onChange={(e) => patch(d, { name: e.target.value })} />
                </label>
                <h4>
                  カラム<span>{d.data.columns.length}</span>
                </h4>
                <div className="column-list">
                  {d.data.columns.map((c, i) => (
                    <div className="column-form" key={c.id}>
                      <button
                        className="col-toggle"
                        aria-expanded={col === c.id}
                        onClick={() => setCol(col === c.id ? '' : c.id)}
                      >
                        <ChevronRight />
                        {c.name || '新規カラム'}
                        <small>{c.type}</small>
                      </button>
                      {col === c.id && (
                        <ColumnForm
                          col={c}
                          tables={tables}
                          change={(p) =>
                            patch(d, {
                              columns: d.data.columns.map((c, j) => (j === i ? { ...c, ...p } : c)),
                            })
                          }
                          request={() => desk.request(d, c.id)}
                          canRequest={!!d.version}
                          remove={() => {
                            patch(d, { columns: d.data.columns.filter((_, j) => j !== i) })
                            setCol('')
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <button className="secondary" onClick={() => addColumn(d)}>
                  <Plus />
                  カラムを追加
                </button>
                <References desk={desk} id={d.id} />
                {byKind(desk.docs, 'graph')
                  .filter((g) => g.data.nodes.some((n) => n.id === d.id))
                  .map((g) => (
                    <button className="text-action" key={g.id} onClick={() => desk.go('graph', g.id, d.id)}>
                      {g.id} の要件定義へ
                      <ArrowUpRight />
                    </button>
                  ))}
              </aside>
            )}
          </div>
          <div className="canvas-caption">
            テーブルを選択して編集 · 右端から別のテーブルの左端へ接続すると外部キーを追加
            <span>
              {tables.length} テーブル　{relations.length} 関連
            </span>
          </div>
        </div>
      )}
      {addPopup && (
        <AddDesign name="テーブル" candidates={candidates} add={add} close={() => setAdd(false)} />
      )}
    </>
  )
}

function ColumnForm({
  col: c,
  change,
  tables,
  remove,
  request,
  canRequest,
}: {
  col: Column
  change: (p: Partial<Column>) => void
  tables: Doc<'table'>[]
  remove: () => void
  request: () => void
  canRequest: boolean
}) {
  const ref = tables.find((t) => t.id === c.refTable)
  return (
    <div className="col-fields">
      <label>
        カラム論理名
        <input autoFocus={!c.name} value={c.name} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <label>
        論理型
        <input value={c.type} list="types" onChange={(e) => change({ type: e.target.value })} />
      </label>
      <datalist id="types">
        {['文字列', '整数', '小数', '日付', '日時', '真偽値'].map((v) => (
          <option value={v} key={v} />
        ))}
      </datalist>
      <div className="row">
        <label>
          <input
            type="checkbox"
            checked={c.pk}
            onChange={(e) => change({ pk: e.target.checked, required: e.target.checked || c.required })}
          />
          主キー
        </label>
        <label>
          <input
            type="checkbox"
            checked={c.required}
            disabled={c.pk}
            onChange={(e) => change({ required: e.target.checked })}
          />
          必須
        </label>
        <label>
          <input type="checkbox" checked={c.unique} onChange={(e) => change({ unique: e.target.checked })} />
          一意
        </label>
      </div>
      <label>
        参照テーブル
        <select
          value={c.refTable || ''}
          onChange={(e) => {
            const table = tables.find((t) => t.id === e.target.value)
            change({
              refTable: e.target.value,
              refColumn: table?.data.columns.find((c) => c.pk)?.id ?? table?.data.columns[0]?.id ?? '',
              cardinality: table ? '1:N' : '',
            })
          }}
        >
          <option value="">なし</option>
          {tables.map((t) => (
            <option value={t.id} key={t.id}>
              {t.data.name}
            </option>
          ))}
        </select>
      </label>
      {ref && (
        <>
          <label>
            参照カラム
            <select value={c.refColumn || ''} onChange={(e) => change({ refColumn: e.target.value })}>
              {ref.data.columns.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            多重度
            <select value={c.cardinality || ''} onChange={(e) => change({ cardinality: e.target.value })}>
              {['1:N', '1:1', '0..1:N', '0..1:1'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="row">
        <button className="text-action danger" onClick={remove}>
          <Trash2 />
          削除
        </button>
        <div className="spacer" />
        <button disabled={!canRequest} className="text-action" onClick={request}>
          <MessageSquarePlus />
          修正依頼
        </button>
      </div>
    </div>
  )
}
