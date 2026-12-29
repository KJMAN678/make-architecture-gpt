import { useEffect, useRef, useState } from 'react'
import { Code2, MessageSquarePlus, Monitor, MousePointer2, Plus, RotateCcw, Smartphone } from 'lucide-react'
import { byKind, candidatesFor, newScreen, nextId, type Doc } from './model'
import { AddDesign, DocList, Empty, PageTitle, References, Tools, type Desk } from './common'

// Each mock runs in an opaque sandbox. Only mock links and short element
// descriptions cross the frame boundary. Never interpolate a selector as code.
function preview(html: string, pick: boolean) {
  const content = html.replace(/^\s*<!doctype[^>]*>/i, '')
  const restriction =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'"
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${restriction}">
 <script>
 (() => {
 const pick=${pick}
 const send=(type,value)=>parent.postMessage({type,value},"*")
 const describe=el=>(el.innerText||el.getAttribute("aria-label")||el.getAttribute("placeholder")||"").trim().slice(0,60)
 let marked
 window.addEventListener("message",e=>{
  if(e.source!==parent||e.data?.type!=="mag-focus"||typeof e.data.value!=="string")return
  if(marked)marked.removeAttribute("data-mag-selected")
  const target=e.data.value
  if(!target)return
  const value=target.match(/^「([\\s\\S]*?)」 (.+)$/)
  const selector=value?value[2]:target
  const text=value?value[1]:target
  try{marked=document.querySelector(selector)}catch{marked=null}
  if(!marked)marked=Array.from(document.querySelectorAll("body *")).reverse().find(el=>describe(el)===text)
  if(!marked)return
  marked.setAttribute("data-mag-selected","")
  marked.scrollIntoView({block:"center",inline:"center"})
 })
 window.addEventListener("click", e=>{
  const el=e.target, a=el.closest("a[href]"),button=el.closest("button,input[type=button]")
  if (pick) {
   e.preventDefault();e.stopImmediatePropagation()
   const path=[]
   let p=el
   while(p&&p!==document.body&&path.length<6) {
    path.unshift(p.tagName.toLowerCase()+(p.id?"#"+CSS.escape(p.id):":nth-child("+(Array.from(p.parentElement?.children||[]).indexOf(p)+1)+")"))
    if(p.id)break
    p=p.parentElement
   }
   const text=describe(el)
   send("mag-pick",(text?"「"+text+"」 ":"")+path.join(" > "))
  } else {
   const link=a?.getAttribute("href")??button?.getAttribute("onclick")?.match(/^\\s*(?:window\\.)?location(?:\\.href)?\\s*=\\s*["']([^"']+)["']\\s*;?\\s*$/)?.[1]
   if(link&&!link.startsWith("#")){
    e.preventDefault();e.stopImmediatePropagation()
    send("mag-link",link)
   }
  }
 },true)
 document.addEventListener("submit", e=>e.preventDefault())
 })()
 </script>
 ${content}
 <style>[data-mag-selected]{outline:3px solid #059669!important;outline-offset:4px!important}</style>
 ${pick ? '<style>body *{cursor:crosshair!important}body *:hover:not(:has(*:hover)){outline:2px dashed #059669!important;outline-offset:3px;background-color:#34d39917!important}</style>' : ''}`
}

export function Mockups({ desk }: { desk: Desk }) {
  const docs = byKind(desk.docs, 'mockup')
  const d = docs.find((d) => d.id === desk.loc.id) ?? docs[0]
  const [mode, setMode] = useState<'browse' | 'pick' | 'code'>(!d?.version ? 'code' : 'browse')
  const [mobile, setMobile] = useState(false)
  const [addPopup, setAdd] = useState(false)
  const candidates = candidatesFor(desk.docs, 'mockup')
  const frame = useRef<HTMLIFrameElement>(null)
  const [rev, setRev] = useState(0)
  function highlight() {
    if (mode === 'browse')
      frame.current?.contentWindow?.postMessage(
        { type: 'mag-focus', value: desk.loc.target?.slice(0, 350) ?? '' },
        '*',
      )
  }
  useEffect(() => {
    if (desk.loc.target) setMode('browse')
    highlight()
  }, [desk.loc.id, desk.loc.target])
  function add(candidate?: string) {
    const id = candidate || nextId('SCR', [...docs.map((d) => d.id), ...candidates.keys()])
    desk.edit(newScreen(id, candidates.get(id) || undefined))
    desk.go('mockup', id)
    setMode('code')
    setAdd(false)
  }
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (
        !frame.current ||
        e.source !== frame.current.contentWindow ||
        typeof e.data?.value !== 'string' ||
        !d
      )
        return
      const { type, value } = e.data
      if (type === 'mag-pick' && mode === 'pick') desk.request(d, value.slice(0, 350))
      if (type === 'mag-link' && mode === 'browse') {
        const id = value.match(/^(?:\.\/)?(SCR-[A-Z0-9_-]+)\.html(?:[?#].*)?$/)?.[1]
        if (id && docs.some((doc) => doc.id === id)) desk.go('mockup', id)
        else desk.inform('遷移先の画面が見つかりません。SCR-001.html 形式のリンクを確認してください。', true)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [desk, docs, d, mode])
  const addButton = (
    <button className="secondary" onClick={() => (candidates.size ? setAdd(true) : add())}>
      <Plus />
      画面を追加
    </button>
  )
  const header = (
    <>
      <PageTitle kind="mockup" count={docs.length}>
        {d && (
          <>
            <Tools desk={desk} d={d} />
            {addButton}
          </>
        )}
      </PageTitle>
      {addPopup && <AddDesign name="画面" candidates={candidates} add={add} close={() => setAdd(false)} />}
    </>
  )
  if (!d)
    return (
      <>
        {header}
        <Empty
          heading="画面モックを作成"
          text="Desktop で仕様に沿った HTML の生成を依頼するか、画面を追加してください。"
        >
          {addButton}
        </Empty>
      </>
    )
  function change(patch: Partial<Doc<'mockup'>['data']>) {
    desk.edit({ ...d, data: { ...d.data, ...patch } })
  }
  return (
    <>
      {header}
      <div className="split card">
        <DocList docs={docs} desk={desk} selected={d.id} heading="画面">
          <References desk={desk} id={d.id} />
        </DocList>
        <div className="mock">
          <div className="mock-tools row">
            <input
              aria-label="画面名"
              value={d.data.title}
              onChange={(e) => change({ title: e.target.value })}
            />
            <div className="spacer" />
            <div className="switch">
              <button aria-pressed={mode === 'browse'} onClick={() => setMode('browse')}>
                <MousePointer2 />
                操作
              </button>
              <button
                aria-pressed={mode === 'pick'}
                disabled={!d.version}
                onClick={() => setMode('pick')}
                title="箇所を選んで修正依頼"
              >
                <MessageSquarePlus />
                箇所を選択
              </button>
              <button aria-pressed={mode === 'code'} onClick={() => setMode('code')}>
                <Code2 />
                HTML
              </button>
            </div>
          </div>
          {mode === 'code' ? (
            <textarea
              spellCheck={false}
              className="code"
              aria-label="画面の HTML"
              value={d.data.html}
              onChange={(e) => change({ html: e.target.value })}
            />
          ) : (
            <>
              <div className="preview-toolbar row">
                <button className="icon" title="プレビューを再読み込み" onClick={() => setRev((n) => n + 1)}>
                  <RotateCcw />
                </button>
                <span>{mode === 'pick' ? '修正したい箇所をクリックしてください' : d.id + '.html'}</span>
                <div className="spacer" />
                <button
                  className="icon"
                  aria-pressed={!mobile}
                  aria-label="デスクトップ"
                  onClick={() => setMobile(false)}
                >
                  <Monitor />
                </button>
                <button
                  className="icon"
                  aria-pressed={mobile}
                  aria-label="モバイル"
                  onClick={() => setMobile(true)}
                >
                  <Smartphone />
                </button>
              </div>
              <div className={'preview ' + (mobile ? 'mobile' : '')}>
                <iframe
                  title="画面プレビュー"
                  ref={frame}
                  key={d.id + rev}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  onLoad={highlight}
                  srcDoc={preview(d.data.html, mode === 'pick')}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
