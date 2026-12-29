export type Project = { id: string; name: string; path: string }
export type Workspace = { projects: Project[]; target: string; executable: string; home?: string }
export type Outline = { markdown: string; items: { id: string; name: string; line: number }[] }
export type Spec = { id: string; text: string; screens: string[]; apis: string[]; tables: string[] }
export type Section = { id: string; title: string; reason: string; specs: Spec[] }
export type Requirement = { featureId: string; title: string; reason: string; sections: Section[] }
export type Mockup = { title: string; html: string }
export type XY = { x: number; y: number }
export const prefixes = {
  actor: 'ACT',
  screen: 'SCR',
  api: 'API',
  control: 'CTL',
  table: 'TBL',
  external: 'EXT',
}
export type ElementType = keyof typeof prefixes
export const typeNames: Record<ElementType, string> = {
  actor: '利用者',
  screen: '画面',
  api: 'API',
  control: '処理',
  table: 'テーブル',
  external: '外部サービス',
}
export type ElementNode = {
  id: string
  type: ElementType
  name: string
  method?: string
  path?: string
  summary?: string
  position?: XY
}
export type Link = { from: string; to: string; label: string }
export type Graph = { nodes: ElementNode[]; edges: Link[] }
export type Column = {
  id: string
  name: string
  type: string
  pk: boolean
  required: boolean
  unique: boolean
  refTable?: string
  refColumn?: string
  cardinality?: string
}
export type Table = { name: string; columns: Column[]; position?: XY }
export type Contents = {
  features: Outline
  requirement: Requirement
  mockup: Mockup
  graph: Graph
  table: Table
}
export type Kind = keyof Contents
export const labels = {
  features: '機能一覧',
  requirement: '要求整理',
  mockup: '画面モック',
  graph: '要件定義',
  table: 'テーブル設計',
}
export type Doc<K extends Kind = Kind> = { kind: K; id: string; version: string; data: Contents[K] }
export type Change = Doc & { projectId: string }
export type Issue = { kind: Kind; id: string; target: string; text: string; level: 'error' | 'warning' }
export type Status =
  'open' | 'working' | 'done' | 'confirmed' | 'withdrawn' | 'pending' | 'approved' | 'rejected' | 'resolved'
export const statusNames: Record<Status, string> = {
  open: '未対応',
  working: '対応中',
  done: '対応済み',
  confirmed: '確認完了',
  withdrawn: '取り下げ',
  pending: '承認待ち',
  approved: '承認済み',
  rejected: '却下',
  resolved: '解決済み',
}
export type Ticket = {
  id: string
  kind: Kind
  docId: string
  target: string
  type: 'finding' | 'request' | 'proposal'
  text: string
  status: Status
  createdAt: string
  before?: unknown
  change?: Doc
}
export type State = { project: Project; docs: Doc[]; tickets: Ticket[]; issues: Issue[] }
export const pending = (t: Ticket) => ['open', 'working', 'done', 'pending'].includes(t.status)
export type Panel = 'request' | 'proposal' | 'checks' | 'output'
export type Location = { kind: Kind; id: string; target?: string }
export const key = (p: string, d: Location) => p + '/' + d.kind + '/' + d.id
export const byKind = <K extends Kind>(docs: Doc[], kind: K) =>
  docs.filter((d) => d.kind === kind) as Doc<K>[]
export const nextId = (prefix: string, ids: string[]) => {
  const max = Math.max(
    0,
    ...ids
      .filter((id) => id.startsWith(prefix + '-'))
      .map((id) => Number(id.slice(prefix.length + 1)))
      .filter(Number.isSafeInteger),
  )
  return prefix + '-' + String(max + 1).padStart(3, '0')
}
export function title(d: Doc) {
  if ('title' in d.data) return d.data.title
  if ('name' in d.data) return d.data.name
  return d.kind === 'features' ? '機能一覧' : d.id
}
export const blankColumn = (id: string): Column => ({
  id,
  name: '',
  type: '文字列',
  pk: false,
  required: false,
  unique: false,
})
export function related(docs: Doc[], id: string) {
  return byKind(docs, 'requirement').flatMap((d) =>
    d.data.sections.flatMap((section) =>
      section.specs
        .filter((s) => [...s.screens, ...s.apis, ...s.tables].includes(id))
        .map((spec) => ({ req: d, spec })),
    ),
  )
}
export function readable(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
export async function api<T>(op: string, params: object = {}): Promise<T> {
  const res = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Mag-Client': 'browser' },
    body: JSON.stringify({ op, ...params }),
  })
  if (!res.ok) {
    const message = await res.json().catch(() => null)
    throw new Error(message?.error ?? 'ローカルサーバーに接続できません。起動状態を確認してください。')
  }
  return op === 'export' ? ((await res.blob()) as T) : await res.json()
}

export const newScreen = (id: string, title = '新しい画面'): Doc<'mockup'> => ({
  kind: 'mockup',
  id,
  version: '',
  data: {
    title,
    html: '<!doctype html>\n<html lang="ja">\n<meta charset="UTF-8">\n<style>body { font: 16px system-ui; padding: 40px; }</style>\n<h1>新しい画面</h1>\n</html>',
  },
})
export const newTable = (id: string, name = '新しいテーブル'): Doc<'table'> => ({
  kind: 'table',
  id,
  version: '',
  data: { name, columns: [] },
})

// Candidate IDs are assigned at the specification stage. Never reuse them for
// unrelated screens or tables when adding a document from a different tab.
export function candidatesFor(docs: Doc[], kind: 'mockup' | 'table') {
  const candidates = new Map<string, string>()
  const group = kind === 'mockup' ? 'screens' : 'tables'
  const nodeType = kind === 'mockup' ? 'screen' : 'table'
  for (const r of byKind(docs, 'requirement'))
    for (const s of r.data.sections)
      for (const spec of s.specs) for (const id of spec[group]) candidates.set(id, '')
  for (const g of byKind(docs, 'graph'))
    for (const n of g.data.nodes) if (n.type === nodeType) candidates.set(n.id, n.name)
  for (const d of byKind(docs, kind)) candidates.delete(d.id)
  return candidates
}
