import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  FolderPlus,
  Network,
  Plug,
  Plus,
  Search,
  Unplug,
} from 'lucide-react'
import { api, readable, type Workspace, type Project } from './model'
import { Dialog } from './common'

// The diagram is built from the same three layers as a project's design.
function Drawing() {
  return (
    <svg className="drawing" viewBox="0 0 490 274" fill="none" aria-hidden="true">
      <defs>
        <pattern id="graphpaper" width="40" height="21" patternUnits="userSpaceOnUse">
          <path d="M0 0 40 21M40 0 0 21" stroke="#b3d7c8" strokeWidth=".7" />
        </pattern>
        <linearGradient id="wash" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#fff" stopOpacity="0" />
          <stop offset=".65" stopColor="#fff" />
        </linearGradient>
        <mask id="fade">
          <rect width="490" height="274" fill="url(#wash)" />
        </mask>
        <path id="sheet" d="m118 89 151-74 150 74-150 75Z" />
      </defs>
      <path d="M0 0H490V274H0Z" fill="url(#graphpaper)" mask="url(#fade)" />
      <g stroke="#226854" strokeLinejoin="round">
        <use href="#sheet" y="88" fill="#bce9d6" />
        <use href="#sheet" y="81" fill="#fafffc" />
        <path
          d="m147 170 46-22 47 22-46 22zM288 170l46-22 47 22-46 22zm-70 34 46-22 47 22-46 22z"
          fill="#abdfc8"
        />
        <path d="M118 89v88M269 164v88M419 89v88M269 15v81" strokeDasharray="3 4" />
        <use href="#sheet" y="46" fill="#0b6a53" />
        <use href="#sheet" y="40" fill="#73d7ae" />
        <path
          d="m165 129 53 27 100-52 51 25-100 50-54-27m1-48 54 25 45-23"
          stroke="#205d4f"
          strokeWidth="1.6"
        />
        {[
          [164, 129],
          [216, 154],
          [267, 177],
          [367, 129],
        ].map(([x, y]) => (
          <path key={x} d={`M${x} ${y - 5}l11 5-11 6-11-6z`} fill="#fff" />
        ))}
        <use href="#sheet" y="5" fill="#c9eddf" />
        <use href="#sheet" fill="#fcfffd" />
        <g transform="matrix(.88 .44 -.88 .44 269 24)">
          <rect width="148" height="148" rx="6" fill="#fff" />
          <path d="M0 24h148M42 24v124" />
          <path
            d="M9 37h25M9 47h18M9 57h20M9 67h25M9 77h18M53 97h79M53 108h52M53 118h67"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <rect x="54" y="36" width="80" height="48" rx="4" fill="#a6e9cd" />
          <path d="m54 84 29-29 20 18 13-12 18 23" fill="#49ae89" />
          <circle cx="112" cy="48" r="5" fill="#fff" />
          {[11, 21, 31].map((x) => (
            <circle key={x} cx={x} cy="12" r="2.6" fill="#1a785e" />
          ))}
        </g>
        <path d="M61 64h66l35 17m-7 114-34 17H58m277-1 40 20h80" strokeDasharray="4 4" />
        <circle cx="60" cy="64" r="4" fill="#fff" />
        <circle cx="55" cy="212" r="4" fill="#fff" />
        <circle cx="456" cy="231" r="4" fill="#fff" />
      </g>
    </svg>
  )
}

type Props = {
  workspace: Workspace
  open: (id: string) => void
  refresh: () => Promise<void>
  target: (project: Project) => void
}
export function Projects({ workspace, open, refresh, target }: Props) {
  const [mode, setMode] = useState<'create' | 'register'>()
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const projects = workspace.projects.filter((p) =>
    (p.name + ' ' + p.path).toLowerCase().includes(search.trim().toLowerCase()),
  )
  function start(op: 'create' | 'register') {
    setError('')
    setMode(op)
    setName('')
    setPath('')
  }
  async function send(op: string) {
    setBusy(true)
    setError('')
    try {
      const p = await api<Project>(op, { name, path })
      await refresh()
      setMode(undefined)
      open(p.id)
    } catch (err) {
      setError(readable(err))
    } finally {
      setBusy(false)
    }
  }
  async function choose() {
    try {
      const folder = await api<string>('chooseFolder')
      if (folder) setPath(folder)
    } catch (e) {
      setError(readable(e))
    }
  }
  const sample = (
    <button className="sample-link" disabled={busy} onClick={() => send('example')}>
      <BookOpen />
      サンプルで試す
      <ArrowRight />
    </button>
  )
  const create = (
    <button className="primary" onClick={() => start('create')}>
      <Plus />
      新規プロジェクト
    </button>
  )
  return (
    <main className="projects">
      <div className="projects-heading">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h1>プロジェクト</h1>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => start('register')}>
            <FolderOpen />
            既存を開く
          </button>
          {workspace.projects.length > 0 && create}
        </div>
      </div>
      {!mode && error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {workspace.projects.length === 0 ? (
        <section className="welcome">
          <Drawing />
          <div>
            <span className="mini-icon">
              <FolderPlus />
            </span>
            <h2>最初のプロジェクトを作成</h2>
            <p>
              機能のメモから、要求整理、画面モック、ER図まで。
              <br />
              設計データはこの Mac のフォルダに保存されます。
            </p>
            {create}
          </div>
        </section>
      ) : (
        <>
          <div className="project-search">
            <span>
              すべてのプロジェクト <b>{projects.length}</b>
            </span>
            <label className="search">
              <Search />
              <input
                aria-label="検索"
                value={search}
                placeholder="名前・パスで検索"
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
          <section className="project-list">
            {projects.map((p) => (
              <div className="project-row" key={p.id}>
                <button className="project-open" onClick={() => open(p.id)}>
                  <span className="mini-icon">
                    <Folder />
                  </span>
                  <span>
                    <strong>{p.name}</strong>
                    <span>{p.path}</span>
                  </span>
                </button>
                <button
                  className={p.id === workspace.target ? 'tag success' : 'secondary compact'}
                  title={p.id === workspace.target ? 'MCP 操作対象を解除' : 'MCP 操作対象にする'}
                  onClick={() => target(p)}
                >
                  {p.id === workspace.target ? (
                    <>
                      <Check />
                      MCP 操作対象
                    </>
                  ) : (
                    <>
                      <Network />
                      MCP 操作対象にする
                    </>
                  )}
                </button>
                <button aria-label={p.name + 'を開く'} className="icon" onClick={() => open(p.id)}>
                  <ChevronRight />
                </button>
              </div>
            ))}
            {!projects.length && <p className="no-results">一致するプロジェクトはありません。</p>}
          </section>
        </>
      )}
      <div className="sample-footer">
        <div>
          <strong>サンプルプロジェクト</strong>
          <p>「読書ノート」でログインとログアウトの設計を体験できます。</p>
        </div>
        {sample}
      </div>
      {mode && (
        <Dialog
          heading={mode === 'create' ? '新規プロジェクト' : '既存のプロジェクトを開く'}
          onClose={() => setMode(undefined)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              send(mode)
            }}
          >
            {mode === 'create' && (
              <label>
                プロジェクト名
                <input
                  autoFocus
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例　読書ノート"
                />
              </label>
            )}
            <label>
              プロジェクトフォルダ
              <div className="row">
                <input
                  autoFocus={mode === 'register'}
                  required
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="~/Projects/book-notes"
                />
                <button type="button" className="secondary" onClick={choose}>
                  <FolderOpen />
                  選択
                </button>
              </div>
            </label>
            <p className="help">
              {mode === 'create'
                ? '指定したフォルダの中に architecture/ を作成します。既存のリポジトリも指定できます。'
                : 'architecture/project.yaml を含むプロジェクトのルートを選択してください。'}
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={() => setMode(undefined)}>
                キャンセル
              </button>
              <button className="primary" disabled={busy}>
                {mode === 'create' ? '作成する' : '開く'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </main>
  )
}

export function Connection({
  ws,
  current,
  close,
  target,
}: {
  ws: Workspace
  current?: Project
  close: () => void
  target: (p: Project) => void
}) {
  const [provider, setProvider] = useState('claude')
  const [copied, setCopied] = useState('')
  const project = ws.projects.find((p) => p.id === ws.target)
  const env = ws.home ? { MAG_HOME: ws.home } : undefined
  const config =
    provider === 'claude'
      ? JSON.stringify(
          { mcpServers: { 'make-architecture-gpt': { command: ws.executable, args: ['mcp'], env } } },
          null,
          2,
        )
      : `[mcp_servers.make-architecture-gpt]\ncommand = ${JSON.stringify(ws.executable)}\nargs = ["mcp"]` +
        (env ? `\nenv = { MAG_HOME = ${JSON.stringify(env.MAG_HOME)} }` : '')
  return (
    <Dialog heading="MCP 接続設定" onClose={close}>
      <div className="stack">
        <div className="info-strip">
          <Plug />
          <div>
            <strong>操作対象　{project?.name ?? '未指定'}</strong>
            <p>Claude と Codex で共通です。閲覧先を変えても切り替わりません。</p>
          </div>
        </div>
        {current && current.id !== ws.target && (
          <button className="secondary" onClick={() => target(current)}>
            <Network />「{current.name}」を操作対象にする
          </button>
        )}
        {project && (
          <button className="text-action" onClick={() => target(project)}>
            <Unplug />
            操作対象を解除
          </button>
        )}
        <div className="switch">
          {['claude', 'codex'].map((k) => (
            <button
              key={k}
              aria-pressed={provider === k}
              onClick={() => {
                setProvider(k)
                setCopied('')
              }}
            >
              {k === 'claude' ? 'Claude Desktop' : 'Codex Desktop'}
            </button>
          ))}
        </div>
        <p className="help">
          {provider === 'claude'
            ? 'claude_desktop_config.json の mcpServers に追加します。'
            : '~/.codex/config.toml に追加します。'}
          設定後、Desktop アプリを再起動してください。
        </p>
        <pre className="config">{config}</pre>
        <button
          className="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(config)
              setCopied('コピーしました')
            } catch {
              setCopied('上の設定を選択してコピーしてください')
            }
          }}
        >
          <Copy />
          {copied || '設定をコピー'}
        </button>
        <p className="help">
          接続後は Desktop 側で「機能一覧を読んで、不明点を質問してから要求を整理して」と依頼できます。
        </p>
      </div>
    </Dialog>
  )
}
