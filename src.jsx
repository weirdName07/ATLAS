import React,{useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import {Activity,ArrowUp,ArrowUpRight,BookOpen,ChartNoAxesCombined,ChevronDown,Clock3,Download,FileText,Globe2,History,Maximize2,Minimize2,Newspaper,NotebookPen,Plus,Radio,RefreshCw,Search,Sparkles,X,Square} from "lucide-react"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/latin-400.css"
import "./terminal.css"

const api=async(path,opts)=>{
  const res=await fetch("/api/"+path,opts)
  if(!res.ok)throw Error("Request failed ("+res.status+")")
  return res.json()
}
const fmt=(x,n=2)=>x==null?"—":x.toLocaleString("en-US",{minimumFractionDigits:n,maximumFractionDigits:n})
const date=(ts,full=false)=>ts?new Date(ts*1000).toLocaleString("en-GB",{...(full?{month:"short",day:"2-digit"}:{}),hour:"2-digit",minute:"2-digit"}):"—"
const pct=n=>n==null?"—":(n>0?"+":"")+fmt(n)+"%"
const color=n=>n==null?"":n<0?"down":"up"
const periods=["1d","5d","1mo","6mo","1y"]
const companies={MSFT:"Microsoft",GOOGL:"Alphabet",AAPL:"Apple"}
const metrics={revenue:"Revenue",operating:"Operating income",net:"Net income",margin:"Operating margin",growth:"Revenue growth"}
const amount=(r,k)=>r[k]==null?"—":typeof r[k]==="string"?r[k]+"%":"$"+fmt(r[k]/1e9)+"B"

function useFeed(path,ms,initial=null){
  const [state,set]=useState({path,data:initial}),[version,retry]=useState(0)
  useEffect(()=>{
    if(!path)return
    let stopped=false,timer
    async function load(){
      const started=Date.now()
      try{
        const data=await api(path)
        if(!stopped)set({path,data})
      }catch{
        if(!stopped)set(prev=>({path,data:prev.path===path?prev.data:initial,error:true}))
      }
      if(!stopped&&ms)timer=setTimeout(load,Math.max(3000,ms-(Date.now()-started)))
    }
    load()
    return ()=>{stopped=true;clearTimeout(timer)}
  },[path,ms,version])
  return {...(state.path===path?state:{data:initial}),reload:()=>retry(n=>n+1)}
}

function Box({title,icon:Icon,tools,area,children}){
  const [big,expand]=useState(false)
  useEffect(()=>{
    const key=e=>{if(e.key==="Escape")expand(false)}
    if(big)window.addEventListener("keydown",key)
    return ()=>window.removeEventListener("keydown",key)
  },[big])
  return <section className={"box "+area+(big?" expanded":"")}>
    <div className="bar"><Icon size={15}/><h2>{title}</h2><div className="tools">{tools}</div>
      <button aria-label={(big?"Restore ":"Expand ")+title} onClick={()=>expand(!big)}>{big?<Minimize2/>:<Maximize2/>}</button>
    </div>{children}
  </section>
}

function Line({points=[],green=true,large=false,hover}){
  if(points.length<2)return null
  const values=points.map(p=>p[1]),low=Math.min(...values),high=Math.max(...values)
  const x=i=>i*100/(points.length-1),y=v=>high===low?50:95-(v-low)*90/(high-low)
  const path=values.map((v,i)=>(i?"L":"M")+x(i)+" "+y(v)).join(" ")
  return <svg aria-hidden="true" className={(large?"graph ":"spark ")+(green?"up":"down")} viewBox="0 0 100 100" preserveAspectRatio="none">
    {large&&<><defs><linearGradient id="wash" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".25"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/></linearGradient></defs>
      <path d={path+"L100 100H0Z"} fill="url(#wash)"/>
      {hover!=null&&<path d={"M"+x(hover)+" 0v100"} stroke="#a8bacb" vectorEffect="non-scaling-stroke" strokeDasharray="3 4"/>}</>}
    <path d={path} stroke="currentColor" strokeWidth={large?2:1.5} fill="none" vectorEffect="non-scaling-stroke"/>
  </svg>
}

function MarketChart({symbol,period,range,stock,failed}){
  const [idx,point]=useState(null)
  const points=stock?.points||[],v=points.map(p=>p[1]),min=Math.min(...v),max=Math.max(...v)
  const i=idx==null?null:Math.min(idx,points.length-1)
  const quote=points[i]
  return <Box title="Price chart" area="price" icon={Activity} tools={<div className="switch">{periods.map(p=><button key={p} aria-pressed={p===period} onClick={()=>range(p)}>{p.toUpperCase()}</button>)}</div>}>
    {!points.length?<div className="empty">{failed||stock?"Quote unavailable for "+symbol:"Loading "+symbol+"…"}</div>:
    <div className="chartbody">
      <div className="instrument"><b>{symbol}</b><span>{stock.name} · {stock.exchange}</span><a href={stock.url} target="_blank" rel="noreferrer">Yahoo Finance <ArrowUpRight/></a></div>
      <div className="quote"><strong>{fmt(quote?.[1]??stock.price)}</strong>{stock.currency} <b className={color(stock.change)}>{pct(stock.change)}</b><span>{quote?date(quote[0],true):stock.session+" · "+date(stock.timestamp,true)}</span></div>
      <div className="plot" onPointerLeave={()=>point(null)} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();point(Math.max(0,Math.round((e.clientX-r.left)/r.width*(v.length-1))) )}}>
        <Line large points={points} green={stock.change>=0} hover={i}/>
        {[0,.25,.5,.75,1].map(n=><div key={n} className="gridline" style={{top:(5+90*n)+"%"}}><code>{fmt(max-(max-min)*n)}</code></div>)}
        {[0,.25,.5,.75,1].map(n=><time key={n} style={{left:n*100+"%"}}>{period==="1d"?date(points[Math.round(n*(v.length-1))][0]):new Date(points[Math.round(n*(v.length-1))][0]*1000).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</time>)}
      </div>
      <div className="caption">{stock.stale||failed?"Cached · ":""}{period==="1d"?"Change vs previous close":"Change vs first plotted close"} · Quotes may be delayed</div>
    </div>}
  </Box>
}

function News({feed,ask}){
  const [filter,set]=useState("")
  const items=feed.data?.items.filter(x=>!filter||x.publisher===filter)
  const failed=Object.keys(feed.data?.feeds||{}).filter(n=>feed.data.feeds[n].stale)
  return <Box title="World news" area="news" icon={Newspaper} tools={<>
    <select aria-label="Publisher" value={filter} onChange={e=>set(e.target.value)}><option value="">All feeds</option>{Object.keys(feed.data?.feeds||{}).map(n=><option key={n}>{n}</option>)}</select>
    <button aria-label="Refresh headlines" onClick={feed.reload}><RefreshCw/></button></>}>
    <div className="scroll">
      {(feed.error||!!failed.length)&&<small>Unavailable or cached · {failed.join(", ")||"Feeds"}</small>}
      {!items?.length&&<div className="empty">{items||feed.error?"No headlines available":"Fetching headlines…"}</div>}
      {items?.map(n=><div className="story" key={n.url}>
        <div><b>{n.publisher}</b><time>{date(n.time,true)}</time><button title="Discuss in chat" onClick={()=>ask(n)}><Sparkles/></button></div>
        <a target="_blank" rel="noreferrer" href={n.url}>{n.title}</a>
      </div>)}
    </div><footer>RSS · Updates every 2 min</footer>
  </Box>
}

function Financials({feed,company,setCompany}){
  const [metric,show]=useState("revenue"),[focus,select]=useState(false)
  const data=feed.data||{},row=data[company],keys=Object.keys(companies)
  const years=Array.from(new Set(Object.values(data).flatMap(c=>c.rows?.map(r=>r.year)||[]))).sort()
  const lines=focus?Object.keys(metrics).map(k=>[company,k]):keys.map(t=>[t,metric])
  function download(){
    const rows=keys.flatMap(t=>(data[t]?.rows||[]).map(r=>[t,r.end,r.revenue,r.operating,r.net,r.margin,r.growth,r.source]))
    const a=document.createElement("a")
    a.href=URL.createObjectURL(new Blob([["Ticker,Period end,Revenue USD,Operating income USD,Net income USD,Margin %,Growth %",...rows.map(r=>r.join(","))].join("\n")],{type:"text/csv"}))
    a.download="atlas-financials.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  return <Box title="Financials" area="facts" icon={ChartNoAxesCombined} tools={<>
    <select aria-label="Financial view" value={focus?company:"all"} onChange={e=>{select(e.target.value!=="all");if(e.target.value!=="all")setCompany(e.target.value)}}>
      <option value="all">Compare</option>{keys.map(t=><option key={t}>{t}</option>)}</select>
    {!focus&&<select aria-label="Metric" value={metric} onChange={e=>show(e.target.value)}>{Object.keys(metrics).map(k=><option key={k} value={k}>{metrics[k]}</option>)}</select>}
    <button aria-label="Export financials" onClick={download} disabled={!years.length}><Download/></button></>}>
    <div className="scroll">{!years.length?<div className="empty">{feed.error||feed.data?"SEC unavailable":"Fetching SEC financials…"}</div>:
      <table><thead><tr><th>{focus?"Metric":"Company"}</th>{years.map(y=><th key={y}>FY{y}</th>)}</tr></thead>
      <tbody>{lines.map(([t,k])=><tr key={t+k}><td>{focus?metrics[k]:<button onClick={()=>{setCompany(t);select(true)}}>{companies[t]}</button>}</td>
        {years.map(y=>{const r=data[t]?.rows?.find(r=>r.year===y)
          return <td key={y}>{r?<a href={r.source} title={r.end+" · "+(typeof r[k]==="number"?fmt(r[k],0)+" USD":amount(r,k))+" · Open filing"} target="_blank" rel="noreferrer">{amount(r,k)}</a>:"—"}</td>})}</tr>)}</tbody></table>}</div>
    <footer>SEC · USD · Fiscal year-ends differ {feed.error||Object.values(data).some(v=>v.stale)?" · Partial or cached":""}</footer>
  </Box>
}

function Notes({symbol}){
  const [draft,set]=useState({}),[saved,save]=useState(null),[msg,report]=useState("")
  useEffect(()=>{api("notes").then(save).catch(()=>report("Unable to load"))},[])
  const value=draft[symbol]??saved?.[symbol]??""
  async function persist(){
    try{
      await api("notes/"+encodeURIComponent(symbol),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:value})})
      save(old=>({...old,[symbol]:value}));report("")
    }catch{report("Save failed")}
  }
  return <Box title="Notes" area="notes" icon={NotebookPen} tools={<button className="accent" disabled={!saved||value===(saved?.[symbol]??"")} onClick={persist}>Save</button>}>
    <textarea disabled={!saved} aria-label="Ticker notes" maxLength={20000} value={value} onChange={e=>set({...draft,[symbol]:e.target.value})} placeholder={"Write a note on "+symbol+"…"}/>
    <footer>{msg||symbol+" · "+(value===(saved?.[symbol]??"")?"Local":"Unsaved")}</footer>
  </Box>
}

function Conversation({symbol,period,status,draft,write}){
  const [id,open]=useState(null),[log,setLog]=useState([]),[busy,wait]=useState(""),[error,fail]=useState("")
  const [dropdown,toggle]=useState(false),history=useFeed("chats",0,[]),bottom=useRef(),controller=useRef()
  useEffect(()=>{bottom.current?.scrollIntoView({block:"nearest"})},[log,busy])
  async function load(i){
    toggle(false);fail("");write("")
    try{setLog(i?await api("chats/"+i):[]);open(i)}catch{fail("Unable to open conversation.")}
  }
  async function submit(question){
    if(!question.trim()||busy)return
    controller.current=new AbortController()
    wait(question);write("");fail("");toggle(false)
    try{
      const r=await api("chat",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.current.signal,body:JSON.stringify({question,chat:id,symbol,period})})
      open(r.chat);setLog(old=>[...old,r]);history.reload()
    }catch(e){fail(e.name==="AbortError"?"Stopped.":"Could not complete the request.");write(question)}
    finally{wait("")}
  }
  return <Box title="Atlas assistant" area="chat" icon={Sparkles} tools={<>
    <button disabled={!!busy} onClick={()=>{history.reload();toggle(!dropdown)}}><History/>History</button>
    <button disabled={!!busy} className="accent" onClick={()=>load(null)}><Plus/>New</button></>}>
    {dropdown&&<div className="history"><div>Saved chats<button onClick={()=>toggle(false)}><X/></button></div>
      {history.data.map(h=><button aria-pressed={id===h.id} key={h.id} onClick={()=>load(h.id)}><span>{h.title}</span><time>{date(h.updated,true)}</time></button>)}
      {!history.data.length&&<small>No conversations yet</small>}</div>}
    <div className="scroll thread">
      {!log.length&&!busy&&<div className="welcome">
        <div className="emblem"><Sparkles size={24}/></div><h3>What are you tracking?</h3>
        <p>Ask about market moves, company filings or the latest headlines.</p>
        {["Interpret the "+symbol+" price chart","Compare FY2025 operating margin","Summarize the latest global news","What was Google Search revenue in FY2025?"].map(t=><button key={t} onClick={()=>submit(t)}>{t}<ArrowUpRight/></button>)}
      </div>}
      {log.map((turn,j)=><div key={j} className="turn"><div className="question">{turn.question}</div>
        <small><Sparkles/>{turn.route} · {date(turn.created,true)}</small>
        <p>{turn.answer}</p>
        {turn.refs.map((r,i)=><details key={i}><summary>[{i+1}] {r.name}</summary><p>{r.text}</p><a target="_blank" rel="noreferrer" href={r.url}>Open original <ArrowUpRight/></a></details>)}
      </div>)}
      {busy&&<><div className="question">{busy}</div><small>Researching…</small></>}
      {error&&<small>{error}</small>}<div ref={bottom}/>
    </div>
    <div className="composer"><textarea aria-label="Ask Atlas" maxLength={900} placeholder="Ask Atlas a question…" value={draft} onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();submit(draft)}}}/>
      <div><span>{symbol} · {period.toUpperCase()}</span><small>{status?.online?"Qwen 3.5 · 9B":"Qwen offline"}</small>
      {busy?<button aria-label="Stop" onClick={()=>controller.current.abort()}><Square/></button>:<button aria-label="Send" disabled={!draft.trim()} onClick={()=>submit(draft)}><ArrowUp/></button>}</div>
    </div>
  </Box>
}

function Clock(){
  const [now,set]=useState(new Date())
  useEffect(()=>{const id=setInterval(()=>set(new Date()),1000);return ()=>clearInterval(id)},[])
  return <time><Clock3/>{now.toLocaleTimeString("en-GB")} · {now.toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</time>
}

export function App(){
  const [symbol,pick]=useState("MSFT"),[period,range]=useState("1d"),[query,type]=useState(""),[draft,write]=useState("")
  const [company,set]=useState("MSFT"),input=useRef()
  const markets=useFeed("markets",60000,[]),news=useFeed("news",120000),statements=useFeed("statements",3600000)
  const status=useFeed("status",60000),docs=useFeed("filings?symbol="+encodeURIComponent(symbol),900000)
  const chart=useFeed("chart?symbol="+encodeURIComponent(symbol)+"&period="+period,60000)
  const stocks=markets.data.filter(r=>!r.symbol.startsWith("^"))
  const matches=markets.data.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(query.toUpperCase()))
  function choose(t){pick(t);if(companies[t])set(t);type("")}
  useEffect(()=>{
    const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();input.current.focus()}}
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key)
  },[])
  return <>
    <header><div className="brand"><svg width="29" height="26" viewBox="0 0 32 30"><path fill="currentColor" d="M0 28 15 1h3l14 27h-7L16.5 11 7 28zM11 28l5.5-10L22 28z"/></svg>ATLAS</div>
      <form className="find" onSubmit={e=>{e.preventDefault();const t=query.trim().toUpperCase();if(t)choose(matches.find(x=>x.symbol===t)?.symbol||matches[0]?.symbol||t)}}>
      <Search/><input ref={input} maxLength={19} value={query} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")type("")}} placeholder="Find a company or enter a ticker"/><kbd>Ctrl K</kbd>
      {query&&<div className="matches">{matches.slice(0,7).map(r=><button key={r.symbol} type="button" onClick={()=>choose(r.symbol)}>{r.symbol} · {r.name}</button>)}{!matches.length&&<button>Look up {query.toUpperCase()}</button>}</div>}</form>
      <div className="right"><span><i className={markets.data.some(x=>!x.stale)?"on":""}/> {markets.data.some(x=>!x.stale)?"Connected":"Checking feeds"}</span><Clock/></div>
    </header>
    <div className="tape">{markets.data.filter(r=>r.symbol.startsWith("^")).map(r=><button key={r.symbol} title={date(r.timestamp,true)} onClick={()=>choose(r.symbol)}><span>{r.name}<b className={color(r.change)}>{r.stale?"Cached":pct(r.change)}</b></span><code>{fmt(r.price)}</code><Line points={r.points} green={r.change>=0}/></button>)}
      {!markets.data.length&&<small>{markets.error?"Index feed unavailable":"Connecting to global indices…"}</small>}</div>
    <main>
      <Box title="Global markets" area="markets" icon={Globe2} tools={<button aria-label="Refresh markets" onClick={()=>{markets.reload();chart.reload()}}><RefreshCw/></button>}>
        <div className="scroll">{stocks.map(r=><button className="stock" key={r.symbol} aria-pressed={symbol===r.symbol} onClick={()=>choose(r.symbol)} title={r.name+" · "+date(r.timestamp,true)}>
          <div><b>{r.symbol}</b><small>{r.name}</small></div><Line points={r.points} green={r.change>=0}/>
          <div><code>{fmt(r.price)}</code><small>{r.currency} · {date(r.timestamp,true)}</small></div><code className={color(r.change)}>{r.stale?"Stale":pct(r.change)}</code>
        </button>)}{!stocks.length&&<div className="empty">{markets.error?"Prices unavailable":"Loading markets…"}</div>}</div>
        <footer>Yahoo Finance · 1 min refresh · May be delayed</footer>
      </Box>
      <MarketChart {...{symbol,period,range,stock:chart.data,failed:chart.error}}/>
      <News feed={news} ask={n=>{write("Discuss this news headline and its potential implications: "+n.title);document.querySelector(".composer textarea")?.focus()}}/>
      <Financials feed={statements} company={company} setCompany={choose}/>
      <Box area="filings" title="SEC filings" icon={FileText} tools={<small>{symbol}{docs.data?.stale?" · Cached":""}</small>}>
        <div className="scroll">{docs.data?.items?.slice(0,60).map(d=><a key={d.url} className="filing" href={d.url} target="_blank" rel="noreferrer"><b>{d.form}</b>{d.date}<ArrowUpRight/></a>)}
        {!docs.data?.items?.length&&<small>{docs.data||docs.error?"No SEC filings available":"Checking EDGAR…"}</small>}</div>
      </Box>
      <Notes symbol={symbol}/>
      <Conversation {...{symbol,period,draft,write,status:status.data}}/>
    </main>
  </>
}

if(typeof document!=="undefined")createRoot(document.getElementById("root")).render(<App/>)
