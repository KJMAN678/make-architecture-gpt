import { useState } from 'react'
import { diffLines } from 'diff'
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  CircleAlert,
  Download,
  FileText,
  Folder,
  GitPullRequest,
  MessageSquareText,
  TriangleAlert,
} from 'lucide-react'
import {
  api,
  labels,
  pending,
  readable,
  statusNames,
  type Doc,
  type Panel,
  type Status,
  type Ticket,
} from './model'
import { Dialog, type Desk } from './common'

type Props = { desk: Desk; refresh: () => Promise<void>; close: () => void }
export function RequestDialog({ desk, refresh, close, d, target }: { d: Doc; target: string } & Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      await api('request', { projectId: desk.state.project.id, kind: d.kind, docId: d.id, target, text })
      await refresh()
      close()
      desk.inform('修正依頼を登録しました。Desktop で対応を指示してください。')
    } catch (e) {
      setError(readable(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog heading="修正依頼を登録" onClose={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="request-target">
          <b>
            {labels[d.kind]} · {d.id}
          </b>
          <small>{target}</small>
        </div>
        <label>
          依頼内容
          <textarea
            required
            autoFocus
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="どう変更したいですか？"
          />
        </label>
        <p className="help">
          登録後、Desktop で「未対応の修正依頼に対応して」と指示してください。AI
          は保存済みのデータを参照します。
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>
            キャンセル
          </button>
          <button className="primary" disabled={!text.trim() || busy}>
            依頼を登録
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function readableData(x: unknown): string {
  if (!x) return ''
  if (typeof x === 'object' && 'markdown' in x) return String(x.markdown)
  if (typeof x === 'object' && 'html' in x && 'title' in x) return x.title + '\n' + x.html
  return JSON.stringify(x, null, 2)
}

export function Diff({ before, after }: { before: unknown; after: unknown }) {
  const a = readableData(before),
    b = readableData(after)
  const parts = diffLines(a, b, { timeout: 300, maxEditLength: 5000 }) ?? [
    { value: a, removed: true, added: false },
    { value: b, added: true, removed: false },
  ]
  return (
    <pre className="diff">
      {parts.map((part, i) => (
        <span key={i} className={part.added ? 'pos' : part.removed ? 'neg' : ''}>
          {part.value
            .trimEnd()
            .split('\n')
            .map((line) => (part.added ? '+ ' : part.removed ? '− ' : '  ') + line)
            .join('\n') + '\n'}
        </span>
      ))}
    </pre>
  )
}
const names = { request: '修正依頼', checks: '設計チェック', proposal: '変更提案', output: '資料出力' }
const icons = { request: MessageSquareText, checks: CheckCheck, proposal: GitPullRequest, output: Download }
const transitions: Partial<Record<Status, [Status, string][]>> = {
  open: [['withdrawn', '取り下げ']],
  working: [['open', '未対応に戻す']],
  done: [
    ['open', '再修正を依頼'],
    ['confirmed', '確認完了'],
  ],
  pending: [
    ['rejected', '却下'],
    ['approved', '承認して反映'],
  ],
}

export function PanelDialog({
  desk,
  refresh,
  close,
  panel,
  drafts,
}: Props & { panel: Panel; drafts: Doc[] }) {
  const { tickets, issues, project } = desk.state
  const [history, setHistory] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const list = tickets.filter(
    (t) => t.type === (panel === 'checks' ? 'finding' : panel) && pending(t) !== history,
  )
  const manual = panel === 'checks' && !history ? issues : []
  const total = issues.length + tickets.filter(pending).length
  const Icon = icons[panel]
  async function transition(t: Ticket, status: Status) {
    setBusy(true)
    setError('')
    try {
      await api('transition', { projectId: project.id, ticketId: t.id, status })
      await refresh()
    } catch (err) {
      setError(readable(err))
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    setBusy(true)
    setError('')
    try {
      const data = await api<Blob>('export', { projectId: project.id })
      const url = URL.createObjectURL(data)
      const a = document.createElement('a')
      a.href = url
      a.download = project.name + '-設計資料.zip'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      setDone(true)
    } catch (e) {
      setError(readable(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog heading={names[panel]} onClose={close} wide={panel === 'proposal'}>
      <div className="stack">
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {panel === 'output' ? (
          <>
            <div className="info-strip">
              <Folder />
              <div>
                <strong>{project.name}</strong>
                <p>architecture/docs/ に生成し、ZIP でダウンロードします。</p>
              </div>
            </div>
            <div className="export-list">
              {[
                'README.md · 目次と未解決事項',
                'features/ · 機能別の要求、仕様、ロバストネス図',
                'database.md · 論理 ER図とテーブル定義',
                'mockups/ · HTML 画面モック',
                'implementation.md · 実装指示書',
              ].map((label) => (
                <p key={label}>
                  <FileText />
                  {label}
                </p>
              ))}
            </div>
            {drafts.length > 0 && (
              <p className="warning-note">
                <TriangleAlert />
                未保存の変更 {drafts.length} 件は出力に含まれません。
              </p>
            )}
            <p className="help">
              未解決事項 {total} 件も出力します。資料を Git
              に含める場合は、依頼や指摘の内容を確認してください。
            </p>
            {done && (
              <p className="ok">
                <Check />
                設計資料を出力しました。
              </p>
            )}
            <button className="primary" disabled={busy} onClick={download}>
              <Download />
              ZIP を出力
            </button>
          </>
        ) : (
          <>
            <div className="switch">
              <button
                aria-pressed={!history}
                onClick={() => {
                  setHistory(false)
                  setError('')
                }}
              >
                未完了
              </button>
              <button
                aria-pressed={history}
                onClick={() => {
                  setHistory(true)
                  setError('')
                }}
              >
                対応履歴
              </button>
            </div>
            {panel === 'checks' && (
              <p className="help">
                保存後に自動検査します。AI レビューは Desktop
                で「設計をレビューして指摘を登録して」と依頼してください。
              </p>
            )}
            {panel === 'request' && !history && (
              <p className="help">
                Desktop で「未対応の修正依頼に対応して」と指示すると、AI が処理を開始します。
              </p>
            )}
            {!manual.length && !list.length && (
              <div className="panel-empty">
                <Icon />
                {history ? '履歴はありません' : names[panel] + 'の未完了項目はありません'}
              </div>
            )}
            {manual.map((i, n) => (
              <article className="ticket" key={n}>
                <div className="row">
                  <span className={'tag ' + (i.level === 'error' ? 'red' : 'warn')}>
                    <CircleAlert />
                    {i.level === 'error' ? 'エラー' : '警告'}
                  </span>
                  <small>
                    自動検査 · {i.id} {i.target !== i.id && i.target}
                  </small>
                </div>
                <p>{i.text}</p>
                <button className="text-action" onClick={() => desk.go(i.kind, i.id, i.target)}>
                  {labels[i.kind]}へ<ArrowUpRight />
                </button>
              </article>
            ))}
            {list.map((t) => {
              const actions: [Status, string][] =
                t.type === 'finding' ? [['resolved', '解決済みにする']] : (transitions[t.status] ?? [])
              const changed =
                t.change &&
                (desk.state.docs.find((d) => d.id === t.docId && d.kind === t.kind)?.version ?? '') !==
                  t.change.version
              const dirty = drafts.some((d) => d.kind === t.kind && d.id === t.docId)
              return (
                <article key={t.id} className="ticket">
                  <div className="row">
                    <span className={'tag ' + (history ? '' : 'success')}>{statusNames[t.status]}</span>
                    <small>
                      {t.type === 'finding' ? 'AI レビュー · ' : ''}
                      {t.docId}
                    </small>
                    <div className="spacer" />
                    <small>{new Date(t.createdAt).toLocaleString('ja-JP')}</small>
                  </div>
                  {t.target && <small className="target-text">{t.target}</small>}
                  <p>{t.text}</p>
                  {t.change && (
                    <details open={!history}>
                      <summary>変更差分</summary>
                      <Diff before={t.before} after={t.change.data} />
                    </details>
                  )}
                  {!history && t.change && (changed || dirty) && (
                    <p className="warning-note">
                      {changed
                        ? '提案後に更新されました。最新の内容で提案を依頼してください。'
                        : '未保存の変更を確認してください。'}
                    </p>
                  )}
                  <div className="row">
                    <button className="text-action" onClick={() => desk.go(t.kind, t.docId, t.target)}>
                      {labels[t.kind]}へ<ArrowUpRight />
                    </button>
                    <div className="spacer" />
                    {!history &&
                      actions.map(([status, label]) => (
                        <button
                          key={status}
                          className={
                            ['confirmed', 'approved', 'resolved'].includes(status)
                              ? 'primary compact'
                              : 'secondary compact'
                          }
                          disabled={busy || !!(status === 'approved' && (changed || dirty))}
                          onClick={() => transition(t, status)}
                        >
                          {label}
                        </button>
                      ))}
                  </div>
                </article>
              )
            })}
          </>
        )}
      </div>
    </Dialog>
  )
}
