import React,{useEffect,useRef,useState} from "react"
import {ArrowUpRight,BookOpen,FileText,Trash2,RefreshCw,Square,Upload} from "lucide-react"
import s from "./research.module.css"

const api="/api/research"
const examples=["Why did Microsoft Cloud gross margin decrease?","Compare FY2025 operating margin","What does Alphabet say about custom TPUs?"]
async function request(path,options){
  const response=await fetch(api+path,options)
  if(!response.ok){
    const info=await response.json().catch(()=>({}))
    throw Error(typeof info.detail==="string"?info.detail:"Request failed. Check the local server.")
  }
  return response
}

function Results({result}){
  const {claims,sources,trace,route,message,question}=result
  function focus(i){
    const target=document.getElementById("source-"+i)
    target.open=true
    target.scrollIntoView({block:"nearest"})
    target.focus()
  }
  return <section className={s.result}>
    <small>{route}{trace&&" · "+(trace.dense?"BM25 + BGE · RRF":"BM25")+(trace.reranked?" · Reranked":"")+" · "+((trace.total_ms||trace.retrieval_ms)/1000).toFixed(1)+"s"}</small>
    <h2>{question}</h2>
    {message&&<p>{message}</p>}
    {claims.map((c,j)=><div key={j} className={s.claim}>{c.answer} {c.refs.map(i=><button key={i} onClick={()=>focus(i)}>[{i}]</button>)}
      <blockquote>{c.quote}</blockquote></div>)}
    {claims.length>0&&trace&&<small>Quotes and numeric matches checked. Review interpretations against the source.</small>}
    {!!sources.length&&<h3>Evidence · {sources.length}</h3>}
    {sources.map((r,i)=><details id={"source-"+(i+1)} key={i} tabIndex={-1} open={!claims.length||i===0}>
      <summary>[{i+1}] {r.ticker} · {r.name}</summary>
      <small>{r.location}{r.published&&" · "+r.published}</small>
      <p>{r.text}</p>
      {r.url&&<a href={r.url} target="_blank" rel="noreferrer">Open SEC filing <ArrowUpRight size={15}/></a>}
    </details>)}
  </section>
}

export default function Research({data}){
  const [status,setStatus]=useState(null),[question,ask]=useState(""),[mode,setMode]=useState("answer")
  const [ticker,scope]=useState(""),[date,asOf]=useState(""),[docs,choose]=useState([])
  const [busy,stage]=useState(""),[error,fail]=useState(""),[result,show]=useState(null)
  const [uploading,upload]=useState(false),[notice,notify]=useState("")
  const controller=useRef()
  async function refresh(){
    try{setStatus(await (await request("")).json())}catch(e){fail(e.message)}
  }
  useEffect(()=>{refresh();return ()=>controller.current?.abort()},[])
  async function run(text){
    if(!text.trim()||busy)return
    controller.current=new AbortController()
    stage("Starting research");show(null);fail("");ask(text)
    try{
      const response=await request("/ask",{method:"POST",signal:controller.current.signal,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({question:text,ticker,mode,as_of:date||null,documents:docs})})
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer="",finished=false
      for(;;){
        const {value,done}=await reader.read()
        if(done)break
        buffer+=value
        const items=buffer.split("\n\n")
        buffer=items.pop()
        for(const item of items){
          const event=JSON.parse(item.replace(/^data: /,""))
          if(event.error)throw Error(event.error)
          if(event.stage)stage(event.stage)
          else {show({...event,question:text});finished=true}
        }
      }
      if(!finished)throw Error("Response interrupted.")
    }catch(e){fail(e.name==="AbortError"?"Research stopped.":e.message)}
    finally{stage("")}
  }
  async function add(e){
    e.preventDefault()
    const form=e.currentTarget,body=new FormData(form)
    if(!body.get("published"))body.delete("published")
    upload(true);notify("");fail("")
    try{
      const info=await (await request("/documents",{method:"POST",body})).json()
      await refresh();form.reset();scope(body.get("ticker"));choose([info.id]);asOf("");show(null)
      notify(info.duplicate?"Existing document selected.":info.passages+" passages added. Selected for research.")
    }catch(e){fail(e.message)}finally{upload(false)}
  }
  async function remove(doc){
    if(!window.confirm("Remove "+doc.name+" and its passages from ATLAS?"))return
    try{
      await request("/documents/"+doc.id,{method:"DELETE"})
      choose(docs.filter(id=>id!==doc.id));show(null);notify("");await refresh()
    }catch(e){fail(e.message)}
  }
  const options=Object.keys(data).map(t=><option key={t} value={t}>{data[t].name}</option>)
  return <div className={s.workspace}>
    <div><h1>Research workspace</h1><p>Ask about annual financials and local documents.</p></div>
    <button className={s.status} onClick={refresh}><i style={{background:status?.online?"#36c98f":"#e4b65d"}}/>{status?status.model+(status.online?" · Local":" · Offline"):"Checking Ollama"} <RefreshCw size={14}/></button>
    <div className={s.work}>
      <form className={s.box} onSubmit={e=>{e.preventDefault();run(question)}}>
        <div className={s.tabs}>{["answer","search"].map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==="answer"?"Ask ATLAS":"Search passages"}</button>)}</div>
        <textarea required minLength={2} maxLength={700} aria-label="Research question" placeholder="Ask a question about your sources…" value={question} onChange={e=>ask(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&e.ctrlKey)e.currentTarget.form.requestSubmit()}}/>
        <div className={s.actions}><small>{docs.length?docs.length+" selected · Documents only":mode==="search"?"All passages in scope":"Financial records + documents"}</small>
        {busy?<button type="button" onClick={()=>controller.current.abort()}><Square size={14}/>Stop</button>:<button className={s.primary} disabled={uploading||!status}>{mode==="answer"?"Ask ATLAS":"Search"} <ArrowUpRight size={16}/></button>}</div>
      </form>
      <div role="status">{busy&&<p>{busy}…</p>}{error&&<p className={s.warning}>{error}</p>}</div>
      {result?<Results result={result}/>:!busy&&<section className={s.examples}>
        <h2><BookOpen size={17}/>Try a question</h2>
        {examples.map(t=><button key={t} onClick={()=>ask(t)}>{t}<ArrowUpRight size={15}/></button>)}
        <p>The library includes one short excerpt per company and Alphabet’s FY2021–25 revenue breakdown. Upload full filings for broader coverage.</p>
      </section>}
    </div>
    <aside className={s.box}>
      <h2><FileText size={17}/>Sources</h2>
      <fieldset disabled={!!busy||uploading}>
        <label>Company<select value={ticker} onChange={e=>{scope(e.target.value);choose([])}}><option value="">All companies</option>{options}</select></label>
        <label>As of · optional<input type="date" value={date} onChange={e=>asOf(e.target.value)}/></label>
        {date&&<p>Undated sources are excluded. The revenue tables use their filing dates.</p>}
        {status?.documents.filter(d=>!ticker||d.ticker===ticker).map(d=><div key={d.id} className={s.doc}>
          <label><input type="checkbox" checked={docs.includes(d.id)} onChange={e=>choose(e.target.checked?[...docs,d.id]:docs.filter(id=>id!==d.id))}/>
          <span>{d.name}<small>{d.ticker} · {d.passages} passages {d.published}</small></span></label>
          {!d.url&&<button aria-label={"Remove "+d.name} onClick={()=>remove(d)}><Trash2 size={15}/></button>}
        </div>)}
        {!!docs.length&&<button onClick={()=>choose([])}>Clear selection</button>}
        <form className={s.upload} onSubmit={add}>
          <h3>Add a document</h3>
          <label>Company<select name="ticker" key={ticker} defaultValue={ticker||"MSFT"}>{options}</select></label>
          <label>Publication date · optional<input name="published" type="date"/></label>
          <input aria-label="Document" required name="file" type="file" accept=".pdf,.html,.htm,.md,.txt"/>
          <small>PDF, HTML, MD or TXT · 15 MB max</small>
          <button><Upload size={15}/>{uploading?"Processing…":"Add to library"}</button>
          {notice&&<p>{notice}</p>}
        </form>
      </fieldset>
      <small>{status?.embedding?"BGE-small + BM25":"BM25 only"}{status?.reranking?" · BGE reranker":""}</small>
    </aside>
  </div>
}
