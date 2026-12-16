import React,{useEffect,useRef,useState} from "react"
import {Activity,ArrowUp,ArrowUpRight,BookOpen,Pencil,History,NotebookPen,Plus,RefreshCw,X,Square,PanelRightClose} from "lucide-react"
import {Handoff} from "./motion.jsx"
import {readChatStream} from "./chatStream.mjs"
import {hosted,hostedQuestion,retryable,retryQuestion,saveThread} from "./connection.mjs"
import {api,priceFmt,pct,color,Box,Line} from "./common.jsx"
import {AtlasMark} from "./Panel.jsx"
import ChatHistory from "./ChatHistory.jsx"
import {Suggestions} from "./Suggestions.jsx"

export function Citations({refs,highlight}){
  return <>{refs.map((r,i)=><div key={i} className="citation">
          {r.chart&&<Line large={false} points={r.chart.points} green={r.chart.change>=0}/>}
          {r.chart&&<button onClick={()=>highlight(r.chart)}><Activity/>Show {r.chart.symbol} findings on chart</button>}
          <details><summary>[{i+1}] {r.name}</summary><p>{r.text}</p><a target="_blank" rel="noreferrer" href={r.url}>Open original <ArrowUpRight/></a></details>
        </div>)}</>
}

export default function Conversation({hidden,symbol,period,status,draft,write,highlight,story,attach,saveInsight,collapse,stock,chartLoading}){
  const [id,open]=useState(null),[log,setLog]=useState([]),[busy,wait]=useState(""),[error,fail]=useState("")
  const [editing,edit]=useState(null),[partial,update]=useState(""),[stage,progress]=useState("")
  const historyButton=useRef()
  const [dropdown,toggle]=useState(false), [generation,renew]=useState(0),fresh=useRef(),request=useRef(0),bottom=useRef(),controller=useRef(),input=useRef()
  useEffect(()=>{if(hidden)toggle(false)},[hidden])
  useEffect(()=>{const el=bottom.current?.parentElement;if(el)el.scrollTop=el.scrollHeight},[log,busy,partial])
  async function load(i){
    const seq=++request.current
    toggle(false);fail("");write("");edit(null);attach(null)
    try{const turns=i?await api("chats/"+i):[]
      if(seq!==request.current)return
      fresh.current=null;renew(n=>n+1);reveal({});setLog(turns);attach(turns.at(-1)?.story??null);open(i);input.current?.focus()}catch{fail("Unable to open conversation.")}
  }
  async function submit(question,retryIndex=null){
    if(!question.trim()||busy)return
    request.current++
    const index=retryIndex??editing
    if(retryIndex!==null){
      edit(index);attach(log[index].story??null)
    }
    controller.current=new AbortController()
    wait(question);write("");fail("");toggle(false);update("");progress("Looking up records")
    try{
      const previous=log.slice(0,index??log.length)
      const payload=retryIndex!==null?retryQuestion(log,index,period):
        hosted?hostedQuestion(question,symbol,period,story,previous):{question,chat:id,symbol,period,edit:editing,story:story?.id}
      const response=await fetch("/api/chat/stream",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},signal:controller.current.signal,
        body:JSON.stringify(payload)})
      if(response.status===429){fail("Please wait a minute before sending another question.");write(question);return}
      if(!response.ok)throw Error()
      const stream={signal:controller.current.signal,update,progress}
      const turn=await readChatStream(response.body,stream)
      stream.signal.throwIfAborted()
      if(retryIndex!==null)attach(turn.story??null)
      else if(story&&!turn.story&&turn.period)attach(null)
      const revision=index!==null
      const chat=hosted?(revision||!id?crypto.randomUUID():id):turn.chat
      const turns=[...previous,{...turn,chat}]
      fresh.current=turns.at(-1)
      if(hosted){
        await saveThread(chat,turns,revision).catch(()=>{
          fail("This browser could not save the chat. It remains open until you leave.")
        })
      }
      open(chat);setLog(turns);edit(null)
    }catch(e){fail(e.name==="AbortError"?"Stopped.":"Could not complete the request. Try again shortly.");write(question)}
    finally{wait("");update("")}
  }
  const [full,reveal]=useState({})
  const subject=stock?.name||symbol
  function pick(question,article){
    if(article)attach(article)
    write(question);input.current?.focus()
  }
  const starters=<Suggestions key={[symbol,period,story?.id,generation].join(":")}
    active={!hidden} {...{symbol,period,story}} pick={q=>pick(q,story)}/>
  return <Box title="Atlas" inactive={hidden} area="chat" icon={AtlasMark} tools={<>
    <button ref={historyButton} aria-expanded={dropdown} disabled={!!busy} onClick={()=>toggle(!dropdown)}><History/>History</button>
    <button disabled={!!busy} className="accent" onClick={()=>load(null)}><Plus/>New</button><button title="Collapse assistant" onClick={collapse}><PanelRightClose/></button></>}>
    {dropdown&&<ChatHistory anchor={historyButton} current={id} load={load} close={()=>toggle(false)}/>}
    <div className="scroll thread">
      {!log.length&&!busy&&story&&<div className="welcome">
        <BookOpen size={24}/><h3>{story.publisher}</h3>
        <p>{story.title}</p>
        {starters}
      </div>}
      {!log.length&&!busy&&!story&&<div className="welcome">
        <Handoff pending={chartLoading} kind="compact" className="context"><small>Research focus · {period.toUpperCase()}</small><h3>{subject}</h3>
        <div>{symbol} · {priceFmt(stock?.price)} {stock?.currency} <span className={color(stock?.change)}>{pct(stock?.change)}</span></div>
        <Line points={stock?.points} green={stock?.change>=0}/></Handoff>
        {starters}
      </div>}
      {log.slice(0,busy&&editing!==null?editing:log.length).map((turn,j)=><div key={id+"-"+j} className="turn">
        <div className="prompt"><button aria-label="Edit prompt" title="Edit prompt" disabled={!!busy} onClick={()=>{edit(j);attach(turn.story??null);write(turn.question);input.current?.focus()}}><Pencil/></button><div className="question">{turn.question}</div></div>
        {turn.story&&<a className="article-title" target="_blank" rel="noreferrer" href={turn.story.url}>{turn.story.title}<ArrowUpRight/></a>}
        <small>{turn.route}{turn.evidenceOnly&&turn.refs.length?" · Source data only":""}</small>
        <p className={turn.answer.length>620&&!full[j]?"clip":""}>{turn.answer}</p>
        <div className="answerActions">{turn.answer.length>620&&<button onClick={()=>reveal({...full,[j]:!full[j]})}>{full[j]?"Less":"Expand answer"}</button>}
        {hosted&&retryable(turn)&&<button title="Retry in a new chat with the original sources" disabled={!!busy||!!draft.trim()||editing!==null} onClick={()=>submit(turn.question,j)}><RefreshCw/>Retry in new chat</button>}
        <button onClick={()=>saveInsight(turn)}><NotebookPen/>Save to notes</button></div>
        <Citations refs={turn.refs} highlight={highlight}/>
        {j===log.length-1&&!busy&&editing===null&&(!story||story.id===turn.story?.id)?
          <Suggestions symbol={turn.symbol} period={turn.period||period} story={turn.story} turn={turn}
            fresh={fresh.current===turn} active={!hidden} pick={q=>pick(q,turn.story)}/>:
          !!turn.suggestions?.length&&!busy&&<details className="suggestions"><summary>Follow-up questions</summary>
            <div className="follow">{turn.suggestions.map(q=><button key={q} onClick={()=>pick(q,turn.story)}>{q}</button>)}</div>
          </details>}
      </div>)}
      {busy&&<div className="turn"><div className="question">{busy}</div>{partial?<><small>{stage}</small><p className="writing">{partial}</p></>:<small className="writing pendingText">{stage}</small>}</div>}
      {error&&<small>{error}</small>}<div ref={bottom}/>
    </div>
    <div className="composer">
      {hosted&&<small className="cloudNotice" title={status?.revision?"Server build "+status.revision:""}>{status?.provider==="groq"?"Chat uses Groq AI.":status?.online?"Older server build. Refresh before retrying.":status?"Cloud AI offline. Quotes, charts and source excerpts available.":"Checking cloud AI…"} History is saved in this browser.</small>}
      {editing!==null&&<div className="editing">Edit · saves as a new chat<button disabled={!!busy} onClick={()=>{edit(null);attach(log.at(-1)?.story??null);write("")}}><X/>Cancel</button></div>}
      {story&&<div className="article-focus"><div><small>{story.publisher} · Follow-ups use this story</small><a href={story.url} target="_blank" rel="noreferrer">{story.title}</a></div><button aria-label="Detach story" title="Detach story" onClick={()=>{attach(null);if(draft===articlePrompt)write("")}}><X/></button></div>}
      <textarea ref={input} readOnly={!!busy} aria-label="Ask Atlas" maxLength={900} placeholder="Ask Atlas a question…" value={draft} onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit(draft)}}}/>
      <div><span>{symbol} · {period.toUpperCase()}</span><small>{status?.online?status.model?.split("/").at(-1):"Data only"}</small>
      {busy?<button aria-label="Stop" onClick={()=>controller.current.abort()}><Square/></button>:<button aria-label="Send" disabled={!draft.trim()} onClick={()=>submit(draft)}><ArrowUp/></button>}</div>
    </div>
  </Box>
}

export const articlePrompt="What is the writer getting at in this article? Explain the evidence, why it matters, and what is still uncertain."
