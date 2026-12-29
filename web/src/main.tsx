import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, CircleAlert, Plug } from 'lucide-react'
import { api, readable, type Change, type Project, type State, type Workspace } from './model'
import { Connection, Projects } from './Projects'
import { Studio } from './Studio'
import mark from './mark.svg'
import './style.css'

function App() {
  const [id, select] = useState(() => localStorage.getItem('lastProject') || '')
  const [ws, setWorkspace] = useState<Workspace>()
  const [state, setState] = useState<State>()
  const [drafts, setDrafts] = useState<Record<string, Change>>({})
  const [connection, setConnection] = useState(false)
  const [notice, setNotice] = useState<{ text: string; bad: boolean }>()
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState('')
  const serial = useRef(0)
  const activeProject = useRef(id)
  const inform = useCallback((text: string, bad = false) => setNotice({ text, bad }), [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), notice.bad ? 8500 : 3000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!Object.keys(drafts).length) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [drafts])
  const open = useCallback((next: string) => {
    if (next !== activeProject.current) {
      activeProject.current = next
      serial.current++
      setState(undefined)
      select(next)
    }
    localStorage.setItem('lastProject', next)
    setError('')
  }, [])
  const refresh = useCallback(async () => {
    // A save or a folder picker can finish after the user switched projects.
    if (id !== activeProject.current) return
    const seq = ++serial.current
    try {
      const workspace = await api<Workspace>('workspace')
      if (serial.current !== seq) return
      setWorkspace(workspace)
      if (id && !workspace.projects.some((p) => p.id === id)) {
        open('')
        return
      }
      const data = id ? await api<State>('snapshot', { projectId: id }) : undefined
      if (seq !== serial.current) return
      setState(data)
      setError('')
    } catch (e) {
      if (seq === serial.current) setError(readable(e))
    }
  }, [id, open])
  useEffect(() => {
    const events = new EventSource('/events?project=' + encodeURIComponent(id))
    events.addEventListener('ready', () => {
      setOffline(false)
      refresh()
    })
    events.onmessage = refresh
    events.onerror = () => setOffline(true)
    refresh()
    return () => {
      events.close()
      serial.current++
    }
  }, [id, refresh])
  async function target(p: Project) {
    try {
      const next = ws?.target === p.id ? '' : p.id
      const workspace = await api<Workspace>('target', { projectId: next })
      setWorkspace(workspace)
      inform(next ? p.name + ' を MCP 操作対象にしました' : 'MCP 操作対象を解除しました')
    } catch (e) {
      inform(readable(e), true)
    }
  }
  const current = ws?.projects.find((p) => p.id === id)
  const linked = ws?.projects.find((p) => p.id === ws.target)
  return (
    <>
      <header className="header">
        <button className="brand" onClick={() => open('')} aria-label="プロジェクト一覧">
          <img alt="" src={mark} />
          <span>
            Make Architecture <b>GPT</b>
          </span>
        </button>
        {current && (
          <>
            <span className="slash">/</span>
            <button className="project-name" title="プロジェクトを切り替え" onClick={() => open('')}>
              <span>{current.name}</span>
              <ChevronDown />
            </button>
          </>
        )}
        <div className="header-right">
          {offline ? (
            <span className="tag warn">再接続中</span>
          ) : (
            <span className="local">
              <i />
              ローカル
            </span>
          )}
          <button className="secondary compact" onClick={() => setConnection(true)} disabled={!ws}>
            <Plug />
            MCP {linked ? <span className="linked">{linked.name}</span> : '接続設定'}
          </button>
        </div>
      </header>
      {error ? (
        <div className="failure stack">
          <CircleAlert />
          {error}
          <button className="secondary" onClick={() => refresh()}>
            再読み込み
          </button>
          <button onClick={() => open('')}>プロジェクト一覧へ</button>
        </div>
      ) : !ws ? (
        <div className="loading">読み込み中…</div>
      ) : !id ? (
        <Projects workspace={ws} open={open} refresh={refresh} target={target} />
      ) : state?.project.id === id ? (
        <Studio
          key={id}
          state={state}
          drafts={drafts}
          setDrafts={setDrafts}
          refresh={refresh}
          inform={inform}
          connect={() => setConnection(true)}
          linked={linked?.id === id}
        />
      ) : (
        <div className="loading">プロジェクトを開いています…</div>
      )}
      {connection && ws && (
        <Connection
          ws={ws}
          current={current}
          close={() => setConnection(false)}
          target={async (p) => {
            await target(p)
            setConnection(false)
          }}
        />
      )}
      {notice && (
        <button
          className={'toast ' + (notice.bad ? 'bad' : '')}
          role="status"
          onClick={() => setNotice(undefined)}
        >
          {notice.bad ? <CircleAlert /> : <CheckCircle2 />}
          {notice.text}
        </button>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
