import React,{useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import {Activity,ArrowUp,ArrowUpRight,BookOpen,Pencil,MessageSquare,Globe2,History,NotebookPen,Plus,RefreshCw,X,Square,Star,PanelRightClose,PanelRightOpen} from "lucide-react"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/latin-400.css"
import "./terminal.css"
import "./desk.css"
import "./pro.css"
import "./motion.css"
import {GlassMenu,GlassSelect,Glide,Handoff,LiquidStar,SearchField,Price} from "./motion.jsx"
import {mergeQuote,subscribeQuotes,tickTime} from "./quotes.mjs"
import {readChatStream} from "./chatStream.mjs"
import {hosted,hostedQuestion,retryable,retryQuestion,saveThread} from "./connection.mjs"
import MarketChart from "./Chart.jsx"
import {News,Article,Financials,Workspace,useNotes} from "./Workspace.jsx"
import {api,fmt,priceFmt,date,pct,color,Box,Line,useFeed,useStored,Drawer,compact} from "./common.jsx"

function useTicks(symbols){
  const [ticks,set]=useState({}),[state,notify]=useState("connecting")
  useEffect(()=>{
    if(!symbols)return
    const wanted=new Set(symbols.split(","))
    const controller=new AbortController()
    let pending={},timer
    function receive(msg){
      if(msg.state)notify(msg.state)
      else if(wanted.has(msg.symbol)&&tickTime(msg)>=tickTime(pending[msg.symbol]))pending[msg.symbol]=msg
    }
    async function subscribe(){
      try{
        const res=await fetch("/api/ticks?symbols="+encodeURIComponent(symbols),{signal:controller.signal})
        if(!res.ok)throw Error()
        const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buffer=""
        for(;;){
          const {done,value}=await reader.read()
          if(done)break
          buffer+=value
          const lines=buffer.split("\n")
          buffer=lines.pop()
          for(const line of lines)if(line.startsWith("data: "))receive(JSON.parse(line.slice(6)))
        }
      }catch{if(!controller.signal.aborted)notify("fallback")}
      if(!controller.signal.aborted)timer=setTimeout(subscribe,10000)
    }
    const disconnect=hosted?subscribeQuotes(symbols,receive,notify):null
    if(!hosted)subscribe()
    set(old=>Object.fromEntries(Object.entries(old).filter(([t])=>wanted.has(t))))
    const id=setInterval(()=>{
      if(Object.keys(pending).length){
        const batch=pending;pending={}
        set(old=>{
          const next={...old}
          for(const [t,tick] of Object.entries(batch))if(tickTime(tick)>=tickTime(old[t]))next[t]=tick
          return next
        })
      }
    },180)
    return ()=>{disconnect?.();controller.abort();clearTimeout(timer);clearInterval(id)}
  },[symbols])
  return {state,apply:(row,period)=>mergeQuote(row,ticks[row?.symbol],period)}
}

function Breadth({rows,open}){
  const active=rows.filter(r=>r.change!=null&&!r.stale)
  if(!active.length)return null
  return <button onClick={open} className="breadth" title="Daily changes in the selected market list">
    <span>Advancers <b className="up">{active.filter(r=>r.change>0).length}</b></span>
    <div className="bars">{active.map(r=><i key={r.symbol} title={r.symbol+" "+pct(r.change)} className={color(r.change)} style={{height:Math.min(23,3+Math.abs(r.change)*5)}}/>)}</div>
    <span>Decliners <b className="down">{active.filter(r=>r.change<0).length}</b></span>
  </button>
}

export function Citations({refs,highlight}){
  return <>{refs.map((r,i)=><div key={i} className="citation">
          {r.chart&&<Line large={false} points={r.chart.points} green={r.chart.change>=0}/>}
          {r.chart&&<button onClick={()=>highlight(r.chart)}><Activity/>Show {r.chart.symbol} findings on chart</button>}
          <details><summary>[{i+1}] {r.name}</summary><p>{r.text}</p><a target="_blank" rel="noreferrer" href={r.url}>Open original <ArrowUpRight/></a></details>
        </div>)}</>
}

function Conversation({hidden,symbol,period,status,draft,write,highlight,story,attach,saveInsight,collapse,stock,chartLoading}){
  const [id,open]=useState(null),[log,setLog]=useState([]),[busy,wait]=useState(""),[error,fail]=useState("")
  const [editing,edit]=useState(null),[partial,update]=useState(""),[stage,progress]=useState("")
  const historyButton=useRef()
  const [dropdown,toggle]=useState(false),history=useFeed("chats",0,[]),bottom=useRef(),controller=useRef(),input=useRef()
  useEffect(()=>{if(hidden)toggle(false)},[hidden])
  useEffect(()=>{const el=bottom.current?.parentElement;if(el)el.scrollTop=el.scrollHeight},[log,busy,partial])
  async function load(i){
    toggle(false);fail("");write("");edit(null);attach(null)
    try{const turns=i?await api("chats/"+i):[];setLog(turns);attach(turns.at(-1)?.story??null);open(i);input.current?.focus()}catch{fail("Unable to open conversation.")}
  }
  async function submit(question,retryIndex=null){
    if(!question.trim()||busy)return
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
      open(chat);setLog(turns);edit(null)
      if(hosted){
        saveThread(chat,turns,revision).then(history.reload).catch(()=>{
          fail("This browser could not save the chat. It remains open until you leave.")
        })
      }else history.reload()
    }catch(e){fail(e.name==="AbortError"?"Stopped.":"Could not complete the request. Try again shortly.");write(question)}
    finally{wait("");update("")}
  }
  const [full,reveal]=useState({})
  const peer={"MSFT":"^IXIC","NVDA":"^IXIC","GOOGL":"^IXIC","AAPL":"^IXIC","AMD":"^IXIC","GC=F":"SI=F","SI=F":"GC=F","CL=F":"BZ=F","BZ=F":"CL=F","BTC-USD":"ETH-USD","ETH-USD":"BTC-USD"}[symbol]||(symbol.endsWith(".NS")?"^NSEI":null)||({"CRYPTOCURRENCY":"BTC-USD","CURRENCY":"EURUSD=X","FUTURE":"GC=F"}[stock?.kind]||"^GSPC")
  const subject=stock?.name||symbol
  const suggestions=["Interpret the "+symbol+" price chart","Compare "+symbol+" vs "+(peer===symbol?"^IXIC":peer)+" price performance","What news could be driving "+subject+" ("+symbol+")?",stock?.kind==="EQUITY"?"Summarize analyst sentiment for "+symbol:"Summarize the latest news for "+subject+" ("+symbol+")","Identify potential risks for "+symbol]
  return <Box title="Atlas assistant" inactive={hidden} area="chat" icon={MessageSquare} tools={<>
    <button ref={historyButton} aria-expanded={dropdown} disabled={!!busy} onClick={()=>{history.reload();toggle(!dropdown)}}><History/>History</button>
    <button disabled={!!busy} className="accent" onClick={()=>load(null)}><Plus/>New</button><button title="Collapse assistant" onClick={collapse}><PanelRightClose/></button></>}>
    {dropdown&&<GlassMenu className="history" anchor={historyButton} close={()=>toggle(false)}><div>Saved chats<button onClick={()=>toggle(false)}><X/></button></div>
      {history.data.map(h=><button aria-pressed={id===h.id} key={h.id} onClick={()=>load(h.id)}><span>{h.title}</span></button>)}
      {!history.data.length&&<small className={history.loading?"pendingText":""}>{history.loading?"Loading chats…":"No conversations yet"}</small>}</GlassMenu>}
    <div className="scroll thread">
      {!log.length&&!busy&&story&&<div className="welcome">
        <BookOpen size={24}/><h3>{story.publisher}</h3>
        <p>{story.title}</p>
        {["What does the reporting add beyond the headline?","Whose perspective shapes the piece, and whose is missing?","Which claims are supported by evidence?"].map(t=><button key={t} onClick={()=>{write(t);input.current?.focus()}}>{t}<ArrowUpRight/></button>)}
      </div>}
      {!log.length&&!busy&&!story&&<div className="welcome">
        <Handoff pending={chartLoading} kind="compact" className="context"><small>Research focus · {period.toUpperCase()}</small><h3>{subject}</h3>
        <div>{symbol} · {priceFmt(stock?.price)} {stock?.currency} <span className={color(stock?.change)}>{pct(stock?.change)}</span></div>
        <Line points={stock?.points} green={stock?.change>=0}/></Handoff><h4>Suggested research</h4>
        {suggestions.map(t=><button key={t} onClick={()=>{write(t);input.current?.focus()}}>{t}<ArrowUpRight/></button>)}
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
        {j===log.length-1&&!busy&&editing===null&&!draft&&(!story||story.id===turn.story?.id)&&<div className="follow">{(turn.story?["What evidence is missing?","Whose view is absent?"]:["What could change that?","Explain the risks for "+turn.symbol]).map(t=><button key={t} onClick={()=>{if(turn.story)attach(turn.story);write(t);input.current?.focus()}}>{t}</button>)}</div>}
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

const articlePrompt="What is the writer getting at in this article? Explain the evidence, why it matters, and what is still uncertain."

const groups={"Indices":"US Markets","Equities":"US Markets","Commodities":"Commodities","Forex":"Currencies","Crypto":"Cryptocurrencies","Rates":"Rates","Watchlists":"US Markets"}
const regions=["US Markets","Europe Markets","Asia Markets","Other Markets"]
const defaults={"Indices":"^GSPC","Equities":"MSFT","Commodities":"GC=F","Forex":"EURUSD=X","Crypto":"BTC-USD","Rates":"^TNX"}
export function Positions({watch,prices,list,close,loading}){
  const [units,save]=useStored("atlas-units-"+list,{})
  const totals=new Map()
  const rows=watch.map(t=>{
    const r=prices[t],supported=["EQUITY","ETF","CRYPTOCURRENCY"].includes(r?.kind)
    const quantity=Number(units[t])
    const value=supported&&r.price!=null&&r.currency&&quantity>0&&Number.isFinite(quantity)?quantity*r.price:null
    if(value!=null)totals.set(r.currency,(totals.get(r.currency)||0)+value)
    return <div key={t} className="position">
      <div><b>{t}</b><small>{r?.price!=null?priceFmt(r.price)+" "+r.currency:"No quote"} {r?.stale?" · Cached":""}</small></div>
      {supported?<><input type="number" min="0" step="any" placeholder="Units" aria-label={t+" units"} value={units[t]??""}
        onChange={e=>{if(e.target.value>=0)save({...units,[t]:e.target.value})}}/>
        <code>{value==null?"—":fmt(value)+" "+r.currency}</code></>:<small>{r?"Watch only":"Unavailable"}</small>}
    </div>
  })
  return <Drawer title={"Portfolio · "+list} close={close}>
    <small>Estimated market value · Quotes may be delayed</small>
    {[...totals].map(([currency,value])=><h3 key={currency}>{fmt(value)} {currency}</h3>)}
    <p>Enter units for stocks, ETFs or crypto. Quantities stay in this browser. Totals exclude missing prices and keep currencies separate.</p>
    <Handoff pending={loading} className="reader" kind="market">{rows}</Handoff><button className="accent" onClick={close}>Manage watchlist <ArrowUpRight/></button>
  </Drawer>
}

export function App(){
  const [symbol,pick]=useState("MSFT"),[period,range]=useState("1d"),[query,type]=useState(""),[draft,write]=useState("")
  const [asset,assetSet]=useState("Equities"),[region,selectRegion]=useState(regions[0]),[snapshot,pin]=useState(null)
  const [lists,store]=useStored("atlas-lists",{"Favorites":["MSFT","AAPL","GC=F"]}),[list,listSet]=useState(Object.keys(lists)[0])
  const [sort,order]=useState("Default"),[filter,filterBy]=useState(""),[term,search]=useState(""),input=useRef()
  const [research,setResearch]=useState(false)
  const [article,open]=useState(null),[story,attach]=useState(null),[tab,select]=useState("sec"),[saved,keep]=useStored("atlas-docs",{})
  const [hidden,collapse]=useStored("atlas-hidden",false),[breadth,view]=useState(false),[notice,alert]=useState("")
  const notes=useNotes()
  const [portfolio,showPositions]=useState(false)
  const group=["Indices","Equities"].includes(asset)?region:groups[asset]
  const custom=asset==="Watchlists",watch=lists[list]||[]
  const markets=useFeed("markets?group="+encodeURIComponent(group)+(custom&&watch.length?"&watch="+encodeURIComponent(watch.join(",")):""),60000)
  const news=useFeed("news",120000),status=useFeed("status",60000),caps=useFeed("caps",1800000,{})
  const chart=useFeed("chart?symbol="+encodeURIComponent(symbol)+"&period="+period,60000)
  const lookup=useFeed(term.length>=2?"lookup?q="+encodeURIComponent(term):null,0,[])
  useEffect(()=>{const id=setTimeout(()=>search(query.trim()),320);return ()=>clearTimeout(id)},[query])
  useEffect(()=>{if(notice){const id=setTimeout(()=>alert(""),3000);return ()=>clearTimeout(id)}},[notice])
  const rows=markets.data?.rows||[]
  const live=useTicks([...new Set([...rows.map(r=>r.symbol),symbol])].join(","))
  const prices=Object.fromEntries(rows.map(r=>[r.symbol,live.apply(r)]))
  const tape=(markets.data?.tape||[]).map(t=>prices[t])
  const visible=live.apply(chart.data,period)
  const stock=snapshot||visible
  const universe=(custom?watch:markets.data?.selected||[]).map(t=>prices[t]).filter(Boolean).filter(r=>{
    const index=r.kind==="INDEX"||r.symbol.startsWith("^")
    return asset==="Indices"?index:asset==="Equities"?!index:true
  }).map(r=>({...r,cap:caps.data?.[r.symbol]}))
  const daily=(r)=>r.change
  const sorting={"Daily change":daily,"Volume":r=>r.volume,"Market cap":r=>r.cap}
  const sorted=universe.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(filter.trim().toUpperCase()))
  if(sorting[sort])sorted.sort((a,b)=>(sorting[sort](b)??-Infinity)-(sorting[sort](a)??-Infinity))
  const local=rows.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(query.trim().toUpperCase()))
  const matches=[...new Map([...local,...(term===query.trim()?lookup.data:[])].map(x=>[x.symbol,x])).values()]
  function choose(t){
    if(!/^\^?[A-Z0-9][A-Z0-9.=~-]{0,18}$/.test(t)){alert("Select a ticker from the results");return}
    setResearch(false);pin(null);pick(t);type("");search("")
  }
  function star(t){
    if(!watch.includes(t)&&watch.length>=26){alert("This watchlist holds 26 instruments");return}
    store({...lists,[list]:watch.includes(t)?watch.filter(a=>a!==t):[...watch,t]})
  }
  function changeAsset(a){
    setResearch(false)
    assetSet(a);filterBy("");order("Default")
    if(a==="Watchlists")return
    const regional=[["^GSPC","MSFT"],["^FTSE","SAP.DE"],["^NSEI","RELIANCE.NS"],["^GSPTSE","BHP.AX"]]
    choose(["Indices","Equities"].includes(a)?regional[regions.indexOf(region)][+(a==="Equities")]:defaults[a])
  }
  function save(item){
    const docs=saved[symbol]||[],exists=docs.some(d=>d.url===item.url)
    keep({...saved,[symbol]:exists?docs.filter(d=>d.url!==item.url):[item,...docs]})
    alert((exists?"Removed from ":"Saved to ")+symbol+" documents")
  }
  function saveInsight(turn){
    if(!notes.ready){alert("Notes are still loading");return}
    const t=turn.symbol||symbol,body=(notes.draft[t]||"")+"\n\n### "+turn.question+"\n\n"+turn.answer+"\n\n"+turn.refs.map(r=>"["+r.name+"]("+r.url+")").join(" · ")+"\n#atlas"
    if(body.length>20000){alert("This note would exceed 20,000 characters");return}
    notes.update(t,body,true);choose(t);select("notes");window.dispatchEvent(new Event("atlas-chart"));alert("Saving insight to "+t+" notes")
  }
  function highlight(data){
    window.dispatchEvent(new Event("atlas-chart"))
    choose(data.symbol);range(data.period);pin(data)
    requestAnimationFrame(()=>document.querySelector(".price")?.scrollIntoView({block:"nearest"}))
  }
  function ask(n){
    window.dispatchEvent(new Event("atlas-chart"));collapse(false);attach(n);write(articlePrompt)
    requestAnimationFrame(()=>document.querySelector(".composer textarea")?.focus())
  }
  useEffect(()=>{
    const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();input.current.focus()}}
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key)
  },[])
  const updated=Math.max(0,...rows.map(r=>prices[r.symbol].timestamp||0),visible?.timestamp||0)
  return <>
    <header><div className="brand"><svg width="29" height="26" viewBox="0 0 32 30"><path fill="currentColor" d="M0 28 15 1h3l14 27h-7L16.5 11 7 28zM11 28l5.5-10L22 28z"/></svg>ATLAS</div>
      <form className="find" onSubmit={e=>{e.preventDefault();const t=query.trim().toUpperCase();if(t)choose(matches.find(x=>x.symbol===t)?.symbol||matches[0]?.symbol||t)}}>
        <SearchField global fieldRef={input} label="Search companies, markets, symbols" value={query} onChange={type} placeholder="Search companies, markets, symbols…"/>
        {query&&<Handoff className="matches" pending={!matches.length&&query.trim().length>=2&&(lookup.loading||term!==query.trim())}>{matches.slice(0,18).map(r=><button key={r.symbol} type="button" onClick={()=>choose(r.symbol)}>{r.symbol} · {r.name} <small>{r.exchange}</small></button>)}{!matches.length&&<button>Look up {query.toUpperCase()}</button>}</Handoff>}
      </form>
      <Glide as="nav" aria-label="Terminal">{["Markets","Equities","Commodities","Forex","Research","Portfolio"].map(n=><button key={n} aria-pressed={research?n==="Research":asset===n||(n==="Portfolio"&&custom)||(n==="Markets"&&["Indices","Rates","Crypto"].includes(asset))} onClick={()=>{
        if(n==="Research"){setResearch(true);select("notes");document.querySelector(".workspace").focus();return}
        if(n==="Portfolio")showPositions(true)
        changeAsset(n==="Portfolio"?"Watchlists":n==="Markets"?"Indices":n)
      }}>{n}</button>)}</Glide>
      <button className="assistantToggle" aria-pressed={!hidden} onClick={()=>{window.dispatchEvent(new Event("atlas-chart"));collapse(!hidden)}}><PanelRightOpen/>Assistant</button>
    </header>
    {hosted&&markets.error&&<div className="apiWarning" role="alert">Market API unavailable. Check the Vercel function at <a href="/api/status" target="_blank" rel="noreferrer">/api/status</a>.</div>}
    <div className="tickerBar"><Handoff className="tape" pending={!markets.data&&!markets.error} kind="tape">{tape.map(r=><button key={r.symbol} aria-pressed={r.symbol===symbol} title={r.session+" · "+date(r.timestamp,true)} onClick={()=>choose(r.symbol)}><span>{r.name}<b className={color(r.change)}>{r.stale?"Cached":pct(r.change)}</b></span><Price value={r.price} format={fmt}/><Line points={r.points} green={r.change>=0}/></button>)}
      {!tape.length&&<small>Index feed unavailable</small>}</Handoff>
      <div className="marketStatus"><span className={visible?.session==="Open"?"up":""}>{symbol} · {visible?.session||"—"}</span><small title="Prices may be delayed. Closed instruments may not change.">{live.state==="subscribed"?"Stream":"Snapshot"} · {updated?new Date(updated*1000).toLocaleTimeString("en-GB"):"—"}</small></div>
    </div>
    <main className={hidden?"wide":""}>
      <Box title="Global markets" area="markets" icon={Globe2} tools={<><button title="Watchlists" onClick={()=>changeAsset("Watchlists")}><Star/>{list}</button><button aria-label="Refresh markets" onClick={()=>{markets.reload();chart.reload()}}><RefreshCw/></button></>}>
        <Glide className="tabs">{Object.keys(groups).filter(a=>a!=="Watchlists").map(a=><button key={a} aria-pressed={a===asset} onClick={()=>changeAsset(a)}>{a}</button>)}</Glide>
        <div className="filters">
          <SearchField label="Filter instruments" placeholder="Filter…" value={filter} onChange={filterBy}/>
          {["Indices","Equities"].includes(asset)&&<GlassSelect aria-label="Market region" value={region} onChange={e=>selectRegion(e.target.value)}>{regions.map(n=><option key={n}>{n}</option>)}</GlassSelect>}
          {custom&&<><GlassSelect aria-label="Watchlist" value={list} onChange={e=>listSet(e.target.value)}>{Object.keys(lists).map(n=><option key={n}>{n}</option>)}</GlassSelect>
            <button title="New watchlist" onClick={()=>{const n=window.prompt("Watchlist name")?.trim().slice(0,24);if(n&&!Object.hasOwn(lists,n)){store({...lists,[n]:[]});listSet(n)}}}><Plus/></button></>}
          <GlassSelect aria-label="Sort instruments" value={sort} onChange={e=>order(e.target.value)}>{["Default",...Object.keys(sorting)].map(n=><option key={n}>{n}</option>)}</GlassSelect>
        </div>
        <div className="row listHead"><button onClick={()=>star(symbol)} title={"Toggle "+symbol+" in "+list}><LiquidStar active={watch.includes(symbol)}/>{symbol}</button><span>Last · 1D change</span></div>
        <Handoff className="scroll" kind="market" pending={!markets.data&&!markets.error} key={asset+group+list}>{sorted.map(r=><div className="watchRow" key={r.symbol}>
          <button className={watch.includes(r.symbol)?"accent":""} aria-pressed={watch.includes(r.symbol)} aria-label={"Toggle "+r.symbol+" in "+list} title={"Toggle in "+list} onClick={()=>star(r.symbol)}><LiquidStar active={watch.includes(r.symbol)}/></button>
          <button className="stock" aria-pressed={symbol===r.symbol} onClick={()=>choose(r.symbol)} title={r.name+" · "+r.kind+" · "+r.exchange+" · "+date(r.timestamp,true)+" · Vol "+compact(r.volume)+" · USD cap "+compact(r.cap)}>
            <div><b>{r.symbol}</b><small>{r.name}</small></div><Line points={r.points} green={r.change>=0}/>
            <div><Price value={r.price}/><small>{sort==="Market cap"?"Cap "+compact(r.cap):sort==="Volume"?"Vol "+compact(r.volume):[r.exchange,r.currency].join(" · ")}</small></div>
            <code className={color(r.change)}>{r.stale?"Stale":pct(r.change)}</code>
          </button></div>)}
          {!sorted.length&&<div className="empty">{markets.error?"Prices unavailable":custom?"Star instruments to add them":"No matching instruments"}</div>}</Handoff>
        <Breadth rows={universe} open={()=>view(true)}/>
      </Box>
      <MarketChart {...{symbol,period,range:p=>{range(p);pin(null)},stock,failed:chart.error,snapshot,clear:()=>pin(null)}}/>
      <News feed={news} ask={ask} symbol={symbol} name={stock?.name} open={open}/>
      <Financials symbol={symbol}/>
      <Workspace key={symbol} {...{symbol,tab,select,notes,saved:saved[symbol]||[],save,open}}/>
      <Conversation {...{hidden,symbol,period,draft,write,status:status.error?null:status.data,highlight,story,attach,stock,chartLoading:chart.loading&&!snapshot,saveInsight,collapse:()=>collapse(true)}}/>
    </main>
    {article&&<Article item={article} ask={ask} save={save} close={()=>open(null)}/>}
    {portfolio&&<Positions {...{watch,prices,list,loading:markets.loading}} close={()=>showPositions(false)}/>}
    {breadth&&<Drawer title="Market breadth" close={()=>view(false)}><h3>{custom?list:asset} · 1D</h3><p>Instruments in this list only. Select a row to inspect the chart.</p>
      {["Advancers","Decliners","Flat","Unavailable"].map((n,i)=>{const data=universe.filter(r=>(r.change==null||r.stale?3:r.change>0?0:r.change<0?1:2)===i).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change))
        return <div key={n}><h4>{n} · {data.length}</h4>{data.map(r=><button className="row" key={r.symbol} onClick={()=>{choose(r.symbol);view(false)}}>{r.symbol}<code className={color(r.change)}>{pct(r.change)}</code></button>)}</div>})}
    </Drawer>}
    {notice&&<div role="status" className="notice">{notice}</div>}
  </>
}
if(typeof document!=="undefined")createRoot(document.getElementById("root")).render(<App/>)
