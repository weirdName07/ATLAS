import React,{useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import "@fontsource-variable/geist"
import "@fontsource-variable/geist-mono"
import "./terminal.css"
import "./desk.css"
import "./pro.css"
import "./motion.css"
import {Glide,Handoff,SearchField,Price} from "./motion.jsx"
import {hosted} from "./connection.mjs"
import MarketChart from "./Chart.jsx"
import {AtlasMark} from "./Panel.jsx"
import useTicks from "./useTicks.jsx"
import Markets,{groups,regions,defaults,Positions} from "./Markets.jsx"
import Conversation,{articlePrompt} from "./Conversation.jsx"
import {News,Article} from "./News.jsx"
import {Financials} from "./Financials.jsx"
import {Workspace,useNotes} from "./Workspace.jsx"
import {fmt,date,pct,color,Line,useFeed,useStored} from "./common.jsx"

export function App(){
  const [symbol,pick]=useState("MSFT"),[period,range]=useState("1d"),[query,type]=useState(""),[draft,write]=useState("")
  const [asset,assetSet]=useState("Equities"),[region,selectRegion]=useState(regions[0]),[snapshot,pin]=useState(null)
  const [lists,store]=useStored("atlas-lists",{"Favorites":["MSFT","AAPL","GC=F"]}),[list,listSet]=useState(Object.keys(lists)[0])
  const [term,search]=useState(""),input=useRef()
  const [research,setResearch]=useState(false)
  const [article,open]=useState(null),[story,attach]=useState(null),[tab,select]=useState("sec"),[saved,keep]=useStored("atlas-docs",{})
  const [hidden,collapse]=useStored("atlas-hidden",false),[notice,alert]=useState("")
  const notes=useNotes()
  const [portfolio,showPositions]=useState(false)
  const group=["Indices","Equities"].includes(asset)?region:groups[asset]
  const custom=asset==="Watchlists",watch=lists[list]||[]
  const markets=useFeed("markets?group="+encodeURIComponent(group)+(custom&&watch.length?"&watch="+encodeURIComponent(watch.join(",")):""),60000)
  const news=useFeed("news",120000),status=useFeed("status",60000)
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
  const local=rows.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(query.trim().toUpperCase()))
  const matches=[...new Map([...local,...(term===query.trim()?lookup.data:[])].map(x=>[x.symbol,x])).values()]
  function choose(t){
    if(!/^\^?[A-Z0-9][A-Z0-9.=~-]{0,18}$/.test(t)){alert("Select a ticker from the results");return}
    setResearch(false);pin(null);pick(t);type("");search("")
  }
  function changeAsset(a){
    setResearch(false)
    assetSet(a)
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
    <header>
      <form className="find" onSubmit={e=>{e.preventDefault();const t=query.trim().toUpperCase();if(t)choose(matches.find(x=>x.symbol===t)?.symbol||matches[0]?.symbol||t)}}>
        <SearchField global fieldRef={input} label="Search companies, markets, symbols" value={query} onChange={type} placeholder="Search companies, markets, symbols…"/>
        {query&&<Handoff className="matches" pending={!matches.length&&query.trim().length>=2&&(lookup.loading||term!==query.trim())}>{matches.slice(0,18).map(r=><button key={r.symbol} type="button" onClick={()=>choose(r.symbol)}>{r.symbol} · {r.name} <small>{r.exchange}</small></button>)}{!matches.length&&<button>Look up {query.toUpperCase()}</button>}</Handoff>}
      </form>
      <Glide as="nav" aria-label="Terminal">{["Markets","Equities","Commodities","Forex","Research","Portfolio"].map(n=><button key={n} aria-pressed={research?n==="Research":asset===n||(n==="Portfolio"&&custom)||(n==="Markets"&&["Indices","Rates","Crypto"].includes(asset))} onClick={()=>{
        if(n==="Research"){setResearch(true);select("notes");document.querySelector(".workspace").focus();return}
        if(n==="Portfolio")showPositions(true)
        changeAsset(n==="Portfolio"?"Watchlists":n==="Markets"?"Indices":n)
      }}>{n}</button>)}</Glide>
      <button className="assistantToggle" aria-label="Toggle Atlas" aria-pressed={!hidden} onClick={()=>{window.dispatchEvent(new Event("atlas-chart"));collapse(!hidden)}}><AtlasMark/>Atlas</button>
    </header>
    {hosted&&markets.error&&<div className="apiWarning" role="alert">Market API unavailable. Check the Vercel function at <a href="/api/status" target="_blank" rel="noreferrer">/api/status</a>.</div>}
    <div className="tickerBar"><Handoff className="tape" pending={!markets.data&&!markets.error} kind="tape">{tape.map(r=><button key={r.symbol} aria-pressed={r.symbol===symbol} title={r.session+" · "+date(r.timestamp,true)} onClick={()=>choose(r.symbol)}><span>{r.name}<b className={color(r.change)}>{r.stale?"Cached":pct(r.change)}</b></span><Price value={r.price} format={fmt}/><Line points={r.points} green={r.change>=0}/></button>)}
      {!tape.length&&<small>Index feed unavailable</small>}</Handoff>
      <div className="marketStatus"><span className={visible?.session==="Open"?"up":""}>{symbol} · {visible?.session||"—"}</span><small title="Prices may be delayed. Closed instruments may not change.">{live.state==="subscribed"?"Stream":"Snapshot"} · {updated?new Date(updated*1000).toLocaleTimeString("en-GB"):"—"}</small></div>
    </div>
    <main className={hidden?"wide":""}>
      <Markets {...{asset,region,selectRegion,group,custom,lists,list,listSet,store,watch,prices,markets,changeAsset,choose,symbol,refresh:chart.reload,alert}}/>
      <MarketChart {...{symbol,period,range:p=>{range(p);pin(null)},stock,failed:chart.error,snapshot,clear:()=>pin(null)}}/>
      <News feed={news} ask={ask} symbol={symbol} name={stock?.name} open={open}/>
      <Financials symbol={symbol} kind={stock?.kind||prices[symbol]?.kind} prices={prices} selected={custom?watch:markets.data?.selected} choose={choose}/>
      <Workspace key={symbol} {...{symbol,tab,select,notes,saved:saved[symbol]||[],save,open}}/>
      <Conversation {...{hidden,symbol,period,draft,write,status:status.error?null:status.data,highlight,story,attach,stock,chartLoading:chart.loading&&!snapshot,saveInsight,collapse:()=>collapse(true)}}/>
    </main>
    {article&&<Article item={article} ask={ask} save={save} close={()=>open(null)}/>}
    {portfolio&&<Positions {...{watch,prices,list,loading:markets.loading}} close={()=>showPositions(false)}/>}
    {notice&&<div role="status" className="notice">{notice}</div>}
  </>
}
if(typeof document!=="undefined")createRoot(document.getElementById("root")).render(<App/>)
