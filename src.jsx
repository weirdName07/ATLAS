import React,{useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import {Activity,ArrowUp,ArrowUpRight,BookOpen,ChartNoAxesCombined,Pencil,MessageSquare,Download,FileText,Globe2,History,Maximize2,Minimize2,Newspaper,NotebookPen,Plus,Radio,RefreshCw,Search,Sparkles,X,Square} from "lucide-react"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/latin-400.css"
import "./terminal.css"
import "./desk.css"

const api=async(path,opts)=>{
  const res=await fetch("/api/"+path,opts)
  if(!res.ok)throw Error("Request failed ("+res.status+")")
  return res.json()
}
const fmt=(x,n=2)=>x==null?"—":x.toLocaleString("en-US",{minimumFractionDigits:n,maximumFractionDigits:n})
const priceFmt=v=>fmt(v,v!=null&&Math.abs(v)<10?5:2)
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
  useEffect(()=>{
    const close=()=>expand(false)
    window.addEventListener("atlas-chart",close)
    return ()=>window.removeEventListener("atlas-chart",close)
  },[])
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

function MarketChart({symbol,period,range,stock,failed,snapshot,clear}){
  const [idx,point]=useState(null)
  const points=stock?.points||[],v=points.map(p=>p[1]),min=Math.min(...v),max=Math.max(...v)
  const i=idx==null?null:Math.min(idx,points.length-1)
  const quote=points[i]
  return <Box title="Price chart" area="price" icon={Activity} tools={<div className="switch">{periods.map(p=><button key={p} aria-pressed={p===period} onClick={()=>range(p)}>{p.toUpperCase()}</button>)}</div>}>
    {!points.length?<div className="empty">{failed||stock?"Quote unavailable for "+symbol:"Loading "+symbol+"…"}</div>:
    <div className="chartbody">
      <div className="instrument"><b>{symbol}</b><span>{stock.name} · {stock.exchange}</span><a href={stock.url} target="_blank" rel="noreferrer">Yahoo Finance <ArrowUpRight/></a></div>
      <div className="quote"><strong>{priceFmt(quote?.[1]??stock.price)}</strong>{stock.currency} <b className={color(stock.change)}>{pct(stock.change)}</b><span>{quote?date(quote[0],true):stock.session+" · "+date(stock.timestamp,true)}</span></div>
      <div className="plot" onPointerLeave={()=>point(null)} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();point(Math.max(0,Math.round((e.clientX-r.left)/r.width*(v.length-1))) )}}>
        {snapshot&&<Findings points={points}/>}
        <Line large points={points} green={stock.change>=0} hover={i}/>
        {[0,.25,.5,.75,1].map(n=><div key={n} className="gridline" style={{top:(5+90*n)+"%"}}><code>{priceFmt(max-(max-min)*n)}</code></div>)}
        {[0,.25,.5,.75,1].map(n=><time key={n} style={{left:n*100+"%"}}>{period==="1d"&&!stock.daily?date(points[Math.round(n*(v.length-1))][0]):new Date(points[Math.round(n*(v.length-1))][0]*1000).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</time>)}
      </div>
      {snapshot?<button className="restore" onClick={clear}>Cited snapshot · Return to current chart <X/></button>:<div className="caption">{stock.daily?"5D daily points · ":""}{stock.stale||failed?"Cached · ":""}{period==="1d"?"Change vs previous close":"Change vs first plotted close"} · Quotes may be delayed</div>}
    </div>}
  </Box>
}

function News({feed,ask}){
  const [filter,set]=useState("")
  const items=feed.data?.items.filter(x=>!filter||x.topic===filter)
  const failed=Object.keys(feed.data?.feeds||{}).filter(n=>feed.data.feeds[n].stale&&(!filter||feed.data.feeds[n].topic===filter))
  return <Box title="News wire" area="news" icon={Newspaper} tools={<>
    <select aria-label="News category" value={filter} onChange={e=>set(e.target.value)}><option value="">All topics</option>{feed.data?.topics?.map(n=><option key={n}>{n}</option>)}</select>
    <button aria-label="Refresh headlines" onClick={feed.reload}><RefreshCw/></button></>}>
    <div className="scroll">
      {(feed.error||!!failed.length)&&<small>Unavailable or cached · {failed.join(", ")||"Feeds"}</small>}
      {!items?.length&&<div className="empty">{items||feed.error?"No headlines available":"Fetching headlines…"}</div>}
      {items?.slice(0,120).map(n=><div className="story" key={n.url}>
        <div><b>{n.publisher}</b><small>{n.topic}</small><time>{date(n.time,true)}</time><button title="Discuss in chat" onClick={()=>ask(n)}><MessageSquare/></button></div>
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

function useTicks(symbols){
  const [ticks,set]=useState({}),[state,notify]=useState("connecting")
  useEffect(()=>{
    if(!symbols)return
    const stream=new EventSource("/api/ticks?symbols="+encodeURIComponent(symbols))
    let pending={}
    stream.onmessage=e=>{
      const msg=JSON.parse(e.data)
      if(msg.state)notify(msg.state)
      else pending[msg.symbol]=msg
    }
    stream.onerror=()=>notify("fallback")
    const id=setInterval(()=>{
      if(Object.keys(pending).length){
        const batch=pending;pending={}
        set(old=>({...old,...batch}))
      }
    },100)
    return ()=>{stream.close();clearInterval(id)}
  },[symbols])
  function apply(row,period="1d"){
    const tick=ticks[row?.symbol]
    if(!tick||!row.points?.length||tick.timestamp<=row.timestamp)return row
    const change=period==="1d"?tick.change:(tick.price/row.points[0][1]-1)*100
    return {...row,...tick,change,points:[...row.points,[tick.timestamp,tick.price]]}
  }
  return {state,apply}
}

function Globe(){
  const ref=useRef()
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas.getContext("2d"),reduce=matchMedia("(prefers-reduced-motion: reduce)")
    let frame,last=-100
    function draw(ms){
      if(!reduce.matches)frame=requestAnimationFrame(draw)
      if(ms-last<50)return
      last=ms
      ctx.clearRect(0,0,320,220)
      const spin=ms*.00019
      for(let j=-15;j<=15;j++){
        const lat=j*Math.PI/32,n=Math.round(66*Math.cos(lat))
        for(let i=0;i<n;i++){
          const lon=i*Math.PI*2/n+spin,x=Math.sin(lon)*Math.cos(lat),y=Math.sin(lat),z=Math.cos(lon)*Math.cos(lat)
          const u=160+93*(x*.94+y*.342),v=110+93*(y*.94-x*.342)
          ctx.fillStyle="rgba(255,181,90,"+(z<0?.14:.42+.54*z)+")"
          ctx.beginPath();ctx.arc(u,v,1.35+.65*z,0,Math.PI*2);ctx.fill()
        }
      }
      ctx.strokeStyle="#fcb15a88";ctx.lineWidth=1.3
      ctx.beginPath();ctx.ellipse(160,110,148,35,-.32,0,Math.PI*2);ctx.stroke()
      ctx.save();ctx.translate(160,110);ctx.rotate(-.32);ctx.fillStyle="#ffe4b6"
      ctx.beginPath();ctx.arc(148*Math.cos(spin*3),35*Math.sin(spin*3),4,0,Math.PI*2);ctx.fill();ctx.restore()
    }
    draw(0);return ()=>cancelAnimationFrame(frame)
  },[])
  return <canvas className="orb" ref={ref} width="320" height="220" aria-hidden="true"/>
}

function Breadth({rows}){
  const active=rows.filter(r=>r.change!=null&&!r.stale)
  if(!active.length)return null
  return <div className="breadth" title="Daily changes in the selected market list">
    <span>Advancers <b className="up">{active.filter(r=>r.change>0).length}</b></span>
    <div className="bars">{active.map(r=><i key={r.symbol} title={r.symbol+" "+pct(r.change)} className={color(r.change)} style={{height:Math.min(23,3+Math.abs(r.change)*5)}}/>)}</div>
    <span>Decliners <b className="down">{active.filter(r=>r.change<0).length}</b></span>
  </div>
}

function Findings({points}){
  const prices=points.map(p=>p[1]),lo=Math.min(...prices),hi=Math.max(...prices)
  const last=points.length-1
  const pins=[["High",prices.indexOf(hi)],["Low",prices.indexOf(lo)],["Last",last]]
  const samples=[...new Set([0,.25,.5,.75,1].map(n=>Math.round(n*last)))]
  return <>{samples.map(i=><span key={i} className="sample" style={{left:(100*i/Math.max(last,1))+"%",top:(hi===lo?50:95-(prices[i]-lo)*90/(hi-lo))+"%"}}/>)}
  {pins.map(([label,i],j)=>{
    if(pins.slice(0,j).some(([,k])=>k===i))return null
    const name=pins.filter(([,k])=>k===i).map(([l])=>l).join(" / ")
    const x=i*100/Math.max(points.length-1,1),y=hi===lo?50:95-(prices[i]-lo)*90/(hi-lo)
    const align=x>65?"left":"right"
    return <span className={"pin "+align+(y<50?" below":" above")} key={label} style={{top:y+"%",left:x+"%"}}>
      <b>{name} {priceFmt(prices[i])}</b></span>
  })}</>
}

function Conversation({symbol,period,status,draft,write,highlight,story,attach}){
  const [id,open]=useState(null),[log,setLog]=useState([]),[busy,wait]=useState(""),[error,fail]=useState("")
  const [editing,edit]=useState(null),[partial,update]=useState(""),[stage,progress]=useState("")
  const [dropdown,toggle]=useState(false),history=useFeed("chats",0,[]),bottom=useRef(),controller=useRef(),input=useRef()
  useEffect(()=>{const el=bottom.current?.parentElement;if(el)el.scrollTop=el.scrollHeight},[log,busy,partial])
  async function load(i){
    toggle(false);fail("");write("");edit(null);attach(null)
    try{const turns=i?await api("chats/"+i):[];setLog(turns);attach(turns.at(-1)?.story??null);open(i);input.current?.focus()}catch{fail("Unable to open conversation.")}
  }
  async function submit(question){
    if(!question.trim()||busy)return
    controller.current=new AbortController()
    wait(question);write("");fail("");toggle(false);update("");progress("Looking up records")
    try{
      const response=await fetch("/api/chat/stream",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.current.signal,
        body:JSON.stringify({question,chat:id,symbol,period,edit:editing,story:story?.id})})
      if(!response.ok)throw Error()
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer="",complete=false
      for(;;){
        const {value,done}=await reader.read()
        if(done)break
        buffer+=value
        const items=buffer.split("\n\n");buffer=items.pop()
        for(const item of items){
          const msg=JSON.parse(item.slice(6))
          if(msg.error)throw Error()
          if(msg.stage)progress(msg.stage)
          if(msg.reset)update("")
          if(msg.delta)update(old=>old+msg.delta)
          if(msg.turn){
            open(msg.turn.chat)
            setLog(old=>[...old.slice(0,editing??old.length),msg.turn])
            edit(null);history.reload();complete=true
          }
        }
      }
      if(!complete)throw Error()
    }catch(e){fail(e.name==="AbortError"?"Stopped.":"Could not complete the request.");write(question)}
    finally{wait("");update("")}
  }
  return <Box title="Atlas assistant" area="chat" icon={MessageSquare} tools={<>
    <button disabled={!!busy} onClick={()=>{history.reload();toggle(!dropdown)}}><History/>History</button>
    <button disabled={!!busy} className="accent" onClick={()=>load(null)}><Plus/>New</button></>}>
    {dropdown&&<div className="history"><div>Saved chats<button onClick={()=>toggle(false)}><X/></button></div>
      {history.data.map(h=><button aria-pressed={id===h.id} key={h.id} onClick={()=>load(h.id)}><span>{h.title}</span></button>)}
      {!history.data.length&&<small>No conversations yet</small>}</div>}
    <div className="scroll thread">
      {!log.length&&!busy&&story&&<div className="welcome">
        <BookOpen size={24}/><h3>{story.publisher}</h3>
        <p>{story.title}</p>
        {["What does the reporting add beyond the headline?","Whose perspective shapes the piece, and whose is missing?","Which claims are supported by evidence?"].map(t=><button key={t} onClick={()=>{write(t);input.current?.focus()}}>{t}<ArrowUpRight/></button>)}
      </div>}
      {!log.length&&!busy&&!story&&<div className="welcome">
        <Globe/><h3>Research desk</h3>
        <p>{symbol} · {period.toUpperCase()} chart selected</p>
        {["Interpret the "+symbol+" price chart","Compare FY2025 operating margin","Summarize the latest global news"].map(t=><button key={t} onClick={()=>{write(t);input.current?.focus()}}>{t}<ArrowUpRight/></button>)}
      </div>}
      {log.slice(0,busy&&editing!==null?editing:log.length).map((turn,j)=><div key={id+"-"+j} className="turn">
        <div className="prompt"><button aria-label="Edit prompt" title="Edit prompt" disabled={!!busy} onClick={()=>{edit(j);attach(turn.story??null);write(turn.question);input.current?.focus()}}><Pencil/></button><div className="question">{turn.question}</div></div>
        {turn.story&&<a className="article-title" target="_blank" rel="noreferrer" href={turn.story.url}>{turn.story.title}<ArrowUpRight/></a>}
        <small>{turn.route}</small>
        <p>{turn.answer}</p>
        {turn.refs.map((r,i)=><div key={i} className="citation">
          {r.chart&&<button onClick={()=>highlight(r.chart)}><Activity/>Show {r.chart.symbol} findings on chart</button>}
          <details><summary>[{i+1}] {r.name}</summary><p>{r.text}</p><a target="_blank" rel="noreferrer" href={r.url}>Open original <ArrowUpRight/></a></details>
        </div>)}
      </div>)}
      {busy&&<div className="turn"><div className="question">{busy}</div>{partial?<><small>Draft · checking citations</small><p className="writing">{partial}</p></>:<small className="writing">{stage}</small>}</div>}
      {error&&<small>{error}</small>}<div ref={bottom}/>
    </div>
    <div className="composer">
      {editing!==null&&<div className="editing">Edit · saves as a new chat<button disabled={!!busy} onClick={()=>{edit(null);attach(log.at(-1)?.story??null);write("")}}><X/>Cancel</button></div>}
      {story&&<div className="article-focus"><div><small>{story.publisher} · Follow-ups use this story</small><a href={story.url} target="_blank" rel="noreferrer">{story.title}</a></div><button aria-label="Detach story" title="Detach story" onClick={()=>{attach(null);if(draft===articlePrompt)write("")}}><X/></button></div>}
      <textarea ref={input} readOnly={!!busy} aria-label="Ask Atlas" maxLength={900} placeholder="Ask Atlas a question…" value={draft} onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit(draft)}}}/>
      <div><span>{symbol} · {period.toUpperCase()}</span><small>{status?.online?"Qwen 3.5 · 9B":"Qwen offline"}</small>
      {busy?<button aria-label="Stop" onClick={()=>controller.current.abort()}><Square/></button>:<button aria-label="Send" disabled={!draft.trim()} onClick={()=>submit(draft)}><ArrowUp/></button>}</div>
    </div>
  </Box>
}

const articlePrompt="What is the writer getting at in this article? Explain the evidence, why it matters, and what is still uncertain."

export function App(){
  const [story,attach]=useState(null)
  const [symbol,pick]=useState("MSFT"),[period,range]=useState("1d"),[query,type]=useState(""),[draft,write]=useState("")
  const [company,set]=useState("MSFT"),input=useRef()
  const [group,selectGroup]=useState("US Markets"),[snapshot,pin]=useState(null),[term,search]=useState("")
  const markets=useFeed("markets?group="+encodeURIComponent(group),60000),news=useFeed("news",120000),statements=useFeed("statements",3600000)
  const status=useFeed("status",60000),docs=useFeed("filings?symbol="+encodeURIComponent(symbol),900000)
  const chart=useFeed("chart?symbol="+encodeURIComponent(symbol)+"&period="+period,60000)
  const lookup=useFeed(term.length>=2?"lookup?q="+encodeURIComponent(term):null,0,[])
  useEffect(()=>{const id=setTimeout(()=>search(query.trim()),350);return ()=>clearTimeout(id)},[query])
  const rows=markets.data?.rows||[]
  const subscription=[...new Set([...rows.map(r=>r.symbol),symbol])].join(",")
  const live=useTicks(subscription)
  const prices=Object.fromEntries(rows.map(r=>[r.symbol,live.apply(r)]))
  const tape=(markets.data?.tape||[]).map(t=>prices[t])
  const stocks=(markets.data?.selected||[]).map(t=>prices[t])
  const visible=live.apply(chart.data,period)
  if(visible?.symbol&&!rows.some(r=>r.symbol===symbol)&&period==="1d"&&query==="")stocks.unshift(visible)
  const local=rows.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(query.trim().toUpperCase()))
  const matches=[...new Map([...local,...(term===query.trim()?lookup.data:[])].map(x=>[x.symbol,x])).values()]
  function choose(t){pin(null);pick(t);if(companies[t])set(t);type("");search("")}
  function highlight(data){
    window.dispatchEvent(new Event("atlas-chart"))
    choose(data.symbol);range(data.period);pin(data)
    requestAnimationFrame(()=>document.querySelector(".price")?.scrollIntoView({block:"nearest",behavior:"smooth"}))
  }
  useEffect(()=>{
    const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();input.current.focus()}}
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key)
  },[])
  return <>
    <header><div className="brand"><svg width="29" height="26" viewBox="0 0 32 30"><path fill="currentColor" d="M0 28 15 1h3l14 27h-7L16.5 11 7 28zM11 28l5.5-10L22 28z"/></svg>ATLAS</div>
      <form className="find" onSubmit={e=>{e.preventDefault();const t=query.trim().toUpperCase();if(t)choose(matches.find(x=>x.symbol===t)?.symbol||(/^[A-Z0-9^.=~-]{1,19}$/.test(t)&&!matches.length?t:matches[0]?.symbol||t))}}>
      <Search/><input ref={input} maxLength={64} value={query} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")type("")}} placeholder="Search global tickers, companies and assets"/><kbd>Ctrl K</kbd>
      {query&&<div className="matches">{matches.slice(0,18).map(r=><button key={r.symbol} type="button" onClick={()=>choose(r.symbol)}>{r.symbol} · {r.name} <small>{r.exchange}</small></button>)}{!matches.length&&<button>Look up {query.toUpperCase()}</button>}</div>}</form>
      <Breadth rows={stocks}/>
    </header>
    <div className="tape">{tape.map(r=><button key={r.symbol} title={date(r.timestamp,true)} onClick={()=>choose(r.symbol)}><span>{r.name}<b className={color(r.change)}>{r.stale?"Cached":pct(r.change)}</b></span><code>{fmt(r.price)}</code><Line points={r.points} green={r.change>=0}/></button>)}
      {!tape.length&&<small>{markets.error?"Index feed unavailable":"Connecting to global indices…"}</small>}</div>
    <main>
      <Box title="Global markets" area="markets" icon={Globe2} tools={<><select aria-label="Market category" value={group} onChange={e=>{selectGroup(e.target.value);document.querySelector(".markets .scroll")?.scrollTo(0,0)}}>{(markets.data?.groups||[group]).map(n=><option key={n}>{n}</option>)}</select><button aria-label="Refresh markets" onClick={()=>{markets.reload();chart.reload()}}><RefreshCw/></button></>}>
        <div className="scroll">{stocks.map(r=><button className="stock" key={r.symbol} aria-pressed={symbol===r.symbol} onClick={()=>choose(r.symbol)} title={r.name+" · "+date(r.timestamp,true)}>
          <div><b>{r.symbol}</b><small>{r.name}</small></div><Line points={r.points} green={r.change>=0}/>
          <div><code key={r.price} className="flash">{priceFmt(r.price)}</code><small>{r.currency} · {date(r.timestamp,true)}</small></div><code className={color(r.change)}>{r.stale?"Stale":pct(r.change)}</code>
        </button>)}{!stocks.length&&<div className="empty">{markets.error?"Prices unavailable":"Loading markets…"}</div>}</div>
        <footer>Yahoo · {live.state==="subscribed"?"Streaming + snapshots":"1 min snapshots"} · May be delayed</footer>
      </Box>
      <MarketChart {...{symbol,period,range:p=>{range(p);pin(null)},stock:snapshot||visible,failed:chart.error,snapshot,clear:()=>pin(null)}}/>
      <News feed={news} ask={n=>{window.dispatchEvent(new Event("atlas-chart"));attach(n);write(articlePrompt);requestAnimationFrame(()=>document.querySelector(".composer textarea")?.focus())}}/>
      <Financials feed={statements} company={company} setCompany={choose}/>
      <Box area="filings" title="SEC filings" icon={FileText} tools={<small>{symbol}{docs.data?.stale?" · Cached":""}</small>}>
        <div className="scroll">{docs.data?.items?.slice(0,60).map(d=><a key={d.url} className="filing" href={d.url} target="_blank" rel="noreferrer"><b>{d.form}</b>{d.date}<ArrowUpRight/></a>)}
        {!docs.data?.items?.length&&<small>{docs.data||docs.error?"No SEC filings available":"Checking EDGAR…"}</small>}</div>
      </Box>
      <Notes symbol={symbol}/>
      <Conversation {...{symbol,period,draft,write,status:status.data,highlight,story,attach}}/>
    </main>
  </>
}

if(typeof document!=="undefined")createRoot(document.getElementById("root")).render(<App/>)
