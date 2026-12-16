import {Glide,Handoff} from "./motion.jsx"
import React,{useState,useEffect,useRef} from "react"
import Markdown from "react-markdown"
import {ArrowUpRight,Bookmark,BookOpen,Download} from "lucide-react"
import {api,Box,Drawer,date,download,useFeed} from "./common.jsx"

function Filing({symbol,item,close,save}){
  const brief=useFeed("brief?symbol="+encodeURIComponent(symbol)+"&filing="+encodeURIComponent(item.url),0)
  return <Drawer title={symbol+" · "+item.form} close={close}><small>Filed {item.date} · Period ended {item.end}</small>
    <h3>{item.title}</h3><div className="actions"><button onClick={()=>save(item)}><Bookmark/>Save</button><a href={item.url} target="_blank" rel="noreferrer">Original SEC document<ArrowUpRight/></a></div>
    <p>{item.form==="10-K"?"Annual results, risks and management discussion":item.form==="10-Q"?"Quarterly statements and business updates":item.form==="8-K"?"Material company update"+(item.codes?" · Items "+item.codes:""):"Issuer disclosure"} · {item.end}</p>
    <h4>Extracted highlights</h4>
    <Handoff className="reader" pending={!brief.data&&!brief.error}>{brief.data?.highlights?.length?brief.data.highlights.map((x,i)=><p key={i}>{x}</p>):<p>No reliable extracts. Open the filing to read it.</p>}</Handoff>
  </Drawer>
}

export function useNotes(){
  const [draft,write]=useState({}),[status,set]=useState({}),[ready,load]=useState(false)
  const cache=useRef({}),timers=useRef({}),requests=useRef({})
  useEffect(()=>{
    let active=true
    cache.current={};write({});load(false);set({})
    api("notes").then(rows=>{if(active){cache.current=rows;write(rows);load(true)}}).catch(()=>{if(active)set({error:true})})
    return ()=>{active=false;Object.values(timers.current).forEach(clearTimeout)}
  },[])
  function update(t,text,fast=false){
    cache.current[t]=text
    write({...cache.current})
    const state=message=>set(s=>({...s,[t]:message}))
    clearTimeout(timers.current[t])
    if(text.length>20000){state("Too long · 20,000 max");return}
    state("Saving…")
    function persist(){
      delete timers.current[t]
      const before=requests.current[t]||Promise.resolve()
      const pending=before.then(()=>api("notes/"+encodeURIComponent(t),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:text}),keepalive:true}))
        .then(()=>{if(cache.current[t]===text)state("Saved")}).catch(()=>{if(cache.current[t]===text)state("Failed · Retry")})
      requests.current[t]=pending
      pending.finally(()=>{if(requests.current[t]===pending)delete requests.current[t]})
    }
    if(fast)persist()
    else timers.current[t]=setTimeout(persist,450)
  }
  return {draft,status,ready,update}
}

export function Workspace({symbol,tab,select,notes,saved,save,open}){
  const docs=useFeed("filings?symbol="+encodeURIComponent(symbol),900000)
  const [preview,toggle]=useState(false),[filing,inspect]=useState(null)
  const coverage=useFeed(tab==="calls"||tab==="reports"?"coverage?symbol="+encodeURIComponent(symbol):null,3600000)
  const body=notes.draft[symbol]||"",status=notes.status[symbol]
  const entries=tab==="sec"?docs.data?.items:tab==="saved"?saved:coverage.data?.[tab]?.items
  const tabs={sec:"SEC Filings",calls:"Earnings Calls",reports:"Analyst Reports",notes:"Research Notes",saved:"Saved Documents"}
  return <Box area="workspace" icon={BookOpen} title="Research workspace" tools={<small>{symbol}</small>}>
    <Glide className="tabs">{Object.entries(tabs).map(([k,v])=><button aria-pressed={k===tab} key={k} onClick={()=>select(k)}>{v}</button>)}</Glide>
    {tab==="notes"?<Handoff className="notesBody" pending={!notes.ready&&!notes.status.error}>
      <div className="noteTools"><button onClick={()=>toggle(!preview)}>{preview?"Edit":"Markdown preview"}</button>
        <small>{Array.from(new Set(body.match(/#[\w-]+/g))).slice(0,4).join(" ")}</small>
        <button disabled={!status?.includes("Retry")} onClick={()=>notes.update(symbol,body,true)}>{notes.status.error?"Load failed":status||"Autosave"}</button>
        <button title="Download Markdown" onClick={()=>download(symbol+".md",body)}><Download/></button></div>
      {preview?<div className="markdown scroll"><Markdown skipHtml components={{img:()=>null}}>{body}</Markdown></div>:
      <textarea disabled={!notes.ready} maxLength={20000} aria-label="Research notes" placeholder={"Notes on "+symbol+" · Markdown and #tags"} value={body} onChange={e=>notes.update(symbol,e.target.value)} onBlur={()=>{if(status==="Saving…")notes.update(symbol,body,true)}}/>}
    </Handoff>:<Handoff className="scroll" key={tab+symbol} pending={tab==="sec"?docs.loading:tab!=="saved"&&coverage.loading}>
      {tab==="reports"&&<small>Public coverage of analyst actions · Full broker reports may require a subscription</small>}
      {tab==="calls"&&<small>Transcript links and earnings coverage</small>}
      {entries?.map(d=><div className="docrow" key={d.url}>
        <b>{d.form||d.publisher}</b>
        {d.form?<button onClick={()=>inspect(d)}>{d.title}{d.codes?" · "+d.codes:""}</button>:d.id?<button onClick={()=>open(d)}>{d.title}</button>:<a href={d.url} target="_blank" rel="noreferrer">{d.title}<ArrowUpRight/></a>}
        <time>{d.date||date(d.time,true)}</time><button className={saved.some(x=>x.url===d.url)?"accent":""} title="Toggle saved document" onClick={()=>save(d)}><Bookmark/></button></div>)}
      {!entries?.length&&<small>{"No "+tabs[tab].toLowerCase()+" for "+symbol}</small>}
    </Handoff>}
    {filing&&<Filing item={filing} symbol={symbol} close={()=>inspect(null)} save={save}/>}
  </Box>
}
