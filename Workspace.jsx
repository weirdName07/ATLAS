import {Glide,GlassSelect,Handoff} from "./motion.jsx"
import React,{useState,useEffect,useRef} from "react"
import Markdown from "react-markdown"
import {ArrowUpRight,Bookmark,BookOpen,ChartNoAxesCombined,Download,FileText,MessageSquare,Newspaper,RefreshCw,X} from "lucide-react"
import {api,Box,Drawer,date,fmt,compact,color,pct,companies,download,useFeed} from "./common.jsx"

const labels={revenue:"Revenue",growth:"YoY growth",margin:"Op. margin",grossMargin:"Gross margin",ebitda:"EBITDA",operating:"Op. income",net:"Net income",fcf:"Free cash flow"}
const formulas={margin:["Operating income ÷ revenue × 100","operating","revenue"],growth:["Change in revenue ÷ prior year revenue × 100","revenue","prior"],grossMargin:["Gross profit ÷ revenue × 100","gross","revenue"],fcf:["Operating cash flow − purchases of property, plant and equipment","cashflow","capex"],ebitda:["Net income + interest expense + income tax + depreciation and amortization","net","interest","tax","da"]}
function metric(row,k){
  const v=row?.[k]
  if(v==null)return "—"
  return k==="growth"?pct(+v):typeof v==="string"?v+"%":"$"+compact(v)
}
function Detail({item,close}){
  const {t,row:r,k}=item
  const [formula,...inputs]=formulas[k]||["Reported USD",k]
  const keys=[...new Set(inputs.flatMap(a=>a==="gross"&&!r.inputs.gross?["revenue","cost"]:a==="da"&&!r.inputs.da?["depreciation","amortization"]:[a]))]
  return <Drawer title={t+" · "+r.end} close={close}>
    <small>{labels[k]} · {r.quarter?"Q"+r.quarter:"FY"} {r.year}</small>
    <h3>{metric(r,k)}</h3><p>{formula}</p>
    {k==="grossMargin"&&!r.inputs.gross&&<p>Gross profit calculated as revenue less cost of revenue.</p>}
    {keys.map(a=><div key={a} className="inputRow"><b>{a} · {r[a]!=null?"$"+fmt(r[a],0):"Unavailable"}</b>
      {r.inputs[a]?.map((v,i)=><div key={i}><p>{v.tag}</p><code>{i?"Subtract ":""}USD {fmt(v.value,0)}</code><small>{v.start} – {v.end}</small>
      <a href={v.url} target="_blank" rel="noreferrer">SEC filing · {v.filed} <ArrowUpRight/></a></div>)}</div>)}
  </Drawer>
}
export function Financials({symbol}){
  const extra=/^[A-Z]{1,5}(-[A-Z])?$/.test(symbol)&&!companies[symbol]?symbol:""
  const feed=useFeed("statements"+(extra?"?symbol="+extra:""),3600000)
  const [quarter,change]=useState(false),[focus,set]=useState(""),[item,inspect]=useState(null)
  const data=feed.data||{},type=quarter?"quarters":"rows"
  const tickers=Object.keys(data).filter(t=>data[t][type]?.length)
  const rows=tickers.flatMap(t=>data[t][type].map(r=>({...r,t})))
  const period=r=>"FY"+String(r.year).slice(2)+(quarter?" Q"+r.quarter:"")
  const periods=Array.from(new Set(rows.map(period))).sort().reverse()
  const [target,choose]=useState("")
  const common=periods.find(p=>tickers.every(t=>data[t][type].some(r=>period(r)===p)))
  const selected=periods.includes(target)?target:common||periods[0]
  const current=tickers.includes(focus)?focus:""
  const list=current?rows.filter(r=>r.t===current).reverse():rows.filter(r=>period(r)===selected)
  const keys=Object.keys(labels)
  function csv(){
    const lines=[["Ticker","Fiscal period","End date",...Object.values(labels),"SEC filing"],...list.map(r=>[r.t,period(r),r.end,...keys.map(k=>r[k]),r.source])]
    download("atlas-"+type+".csv",lines.map(a=>a.join(",")).join("\n"))
  }
  return <Box title="Financials" area="facts" icon={ChartNoAxesCombined} tools={<>
    <GlassSelect aria-label="Frequency" value={type} onChange={e=>{change(e.target.value==="quarters");choose("")}}><option value="rows">Annual</option><option value="quarters">Quarterly</option></GlassSelect>
    <GlassSelect aria-label="Issuer" value={current} onChange={e=>set(e.target.value)}><option value="">Peers</option>{tickers.map(t=><option key={t}>{t}</option>)}</GlassSelect>
    {!current&&<GlassSelect aria-label="Reporting period" value={selected||""} onChange={e=>choose(e.target.value)}>{periods.map(y=><option key={y}>{y}</option>)}</GlassSelect>}
    <button title="Export visible statement" onClick={csv} disabled={!list.length}><Download/></button></>}>
    <Handoff className="scroll" pending={!feed.data&&!feed.error} kind="table">{list.length?<table><thead><tr><th>{current?"Period":"Issuer"}</th>{keys.map(k=><th key={k}>{labels[k]}</th>)}</tr></thead><tbody>
      {list.map(r=><tr key={r.t+r.end} className={r.t===symbol?"selected":""}><td><button onClick={()=>set(current?"":r.t)}>{current?period(r):r.t}</button></td>
        {keys.map(k=><td key={k}><button className={r[k]==null?"":k==="growth"||k.includes("Margin")||k==="margin"||+r[k]<0?color(+r[k]):""} title={labels[k]+" · "+r.end+" · Show calculation"} onClick={()=>inspect({t:r.t,row:r,k})}>{metric(r,k)}</button></td>)}</tr>)}
    </tbody></table>:<div className="empty">No comparable statements</div>}</Handoff>
    <footer>SEC · USD · Fiscal periods differ · Select any value for inputs{extra&&!tickers.includes(extra)&&feed.data?" · "+extra+" unavailable":""}{Object.values(data).some(d=>d.stale&&d.rows)?" · Cached":""}</footer>
    {item&&<Detail item={item} close={()=>inspect(null)}/>}
  </Box>
}

export function rankStory(item,symbol,name){
  const text=item.title.toLowerCase()
  const direct=[name?.split(" ")[0],symbol.split(/[.=^-]/)[0],symbol==="GOOGL"?"google":"",symbol==="GC=F"?"gold":""].filter(w=>w?.length>=3)
  const tag=direct.some(w=>text.includes(w.toLowerCase()))
  const macro=/central bank|inflation|federal reserve|interest rate|dollar|yield|fed |currency/.test(text)
  const related=macro&&["GC=F","SI=F","^TNX","^IRX","^FVX","^TYX"].includes(symbol)||macro&&symbol.endsWith("=X")||
    ["BZ=F","CL=F"].includes(symbol)&&/crude|oil|opec/.test(text)
  const breaking=/\bbreaking\b|^urgent\b/.test(text)
  const pos=/\b(gains?|jumps?|rises?|surges?|soars?|rally|beats?|recovery|upgrades?)\b/.test(text)
  const neg=/\b(loss|slips?|falls?|declines?|plunges?|drops?|cuts?|crisis|downgrades?)\b/.test(text)
  const tone=pos===neg?"Neutral":pos?"Positive":"Negative"
  const score=+tag*10+Number(related)*5+Number(breaking)*7+Number(macro||/earnings|tariff|sanction|recession|war|policy/.test(text))*2
  return {...item,score,tone,breaking,tag:tag?symbol:related?"Macro":""}
}
function Publisher({n}){
  const [missing,set]=useState(false)
  const url=new URL(n.url)
  return <>{missing?<b>{n.publisher[0]}</b>:<img width="14" height="14" loading="lazy" referrerPolicy="no-referrer" alt="" src={"https://"+url.hostname+"/favicon.ico"} onError={()=>set(true)}/>}<b>{n.publisher}</b></>
}
export function Article({item,close,ask,save}){
  const feed=useFeed("story/"+item.id,0)
  const body=feed.data?.paragraphs
  return <Drawer title="News wire" close={close}>
    <small>{item.publisher} · {date(item.time,true)}</small><h3>{item.title}</h3>
    <div className="actions"><button onClick={()=>{close();ask(item)}}><MessageSquare/>Discuss</button><button onClick={()=>save(item)}><Bookmark/>Save</button>
    <a href={item.url} target="_blank" rel="noreferrer">Publisher<ArrowUpRight/></a></div>
    <Handoff className="reader" pending={!feed.data&&!feed.error}>{body?.length?body.map((p,i)=><p key={i}>{p}</p>):<><small>Only the publisher preview is available</small><p>{item.summary}</p></>}</Handoff>
  </Drawer>
}
export function News({feed,ask,symbol,name,open}){
  const [filter,set]=useState(""),[rank,sort]=useState(true)
  const items=React.useMemo(()=>feed.data?.items.filter(x=>!filter||x.topic===filter).map(n=>rankStory(n,symbol,name))
    .sort((a,b)=>rank?b.score-a.score||b.time-a.time:b.time-a.time),[filter,rank,symbol,name,feed.data])
  return <Box title="News wire" area="news" icon={Newspaper} tools={<>
    <GlassSelect aria-label="News category" value={filter} onChange={e=>set(e.target.value)}><option value="">All topics</option>{feed.data?.topics?.map(n=><option key={n}>{n}</option>)}</GlassSelect>
    <button aria-label="Toggle relevance ranking" onClick={()=>sort(!rank)}>{rank?"Ranked":"Latest"}</button><button aria-label="Refresh news" onClick={feed.reload}><RefreshCw/></button></>}>
    <Handoff className="scroll" key={symbol+filter+rank} pending={feed.loading} kind="news">{!items?.length&&<div className="empty">No stories</div>}
      {items?.slice(0,100).map(n=><div className="story" key={n.url}><div><Publisher n={n}/><time>{date(n.time,true)}</time>
        <button title="Discuss in chat" onClick={()=>ask(n)}><MessageSquare/></button></div>
        <button className="headline" onClick={()=>open(n)}>{n.title}</button>
        <div className="tags">{n.breaking&&<b className="down">BREAKING</b>}{n.tag&&<b>{n.tag}</b>}<span>{n.topic}</span>
        <span title="Headline wording only" className={n.tone==="Positive"?"up":n.tone==="Negative"?"down":""}>{n.tone}</span></div></div>)}</Handoff>
    <footer>2 min · Tone from wording · {rank?symbol+" relevance":"Newest first"}{feed.error||Object.values(feed.data?.feeds||{}).some(f=>f.stale)?" · Partial feed":""}</footer>
  </Box>
}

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
      const before=requests.current[t]||Promise.resolve()
      requests.current[t]=before.then(()=>api("notes/"+encodeURIComponent(t),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:text}),keepalive:true}))
        .then(()=>{if(cache.current[t]===text)state("Saved")}).catch(()=>{if(cache.current[t]===text)state("Failed · Retry")})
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
