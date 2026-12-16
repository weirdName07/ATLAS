import React,{useState,useEffect} from "react"
import {ArrowUpRight,Globe2,Plus,RefreshCw,Star} from "lucide-react"
import {GlassSelect,Glide,Handoff,LiquidStar,SearchField,Price} from "./motion.jsx"
import {fmt,priceFmt,date,pct,color,Box,Line,useFeed,useStored,Drawer,compact} from "./common.jsx"

function Breadth({rows,open}){
  const active=rows.filter(r=>r.change!=null&&!r.stale)
  if(!active.length)return null
  return <button onClick={open} className="breadth" title="Daily changes in the selected market list">
    <span>Advancers <b className="up">{active.filter(r=>r.change>0).length}</b></span>
    <div className="bars">{active.map(r=><i key={r.symbol} title={r.symbol+" "+pct(r.change)} className={color(r.change)} style={{height:Math.min(23,3+Math.abs(r.change)*5)}}/>)}</div>
    <span>Decliners <b className="down">{active.filter(r=>r.change<0).length}</b></span>
  </button>
}

export const groups={"Indices":"US Markets","Equities":"US Markets","Commodities":"Commodities","Forex":"Currencies","Crypto":"Cryptocurrencies","Rates":"Rates","Watchlists":"US Markets"}
export const regions=["US Markets","Europe Markets","Asia Markets","Other Markets"]
export const defaults={"Indices":"^GSPC","Equities":"MSFT","Commodities":"GC=F","Forex":"EURUSD=X","Crypto":"BTC-USD","Rates":"^TNX"}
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

export default function Markets({asset,region,selectRegion,group,custom,lists,list,listSet,store,watch,prices,markets,changeAsset,choose,symbol,refresh,alert}){
  const [breadth,view]=useState(false),[sort,order]=useState("Default"),[filter,filterBy]=useState("")
  useEffect(()=>{filterBy("");order("Default")},[asset])
  const caps=useFeed("caps",1800000,{})
  const universe=(custom?watch:markets.data?.selected||[]).map(t=>prices[t]).filter(Boolean).filter(r=>{
    const index=r.kind==="INDEX"||r.symbol.startsWith("^")
    return asset==="Indices"?index:asset==="Equities"?!index:true
  }).map(r=>({...r,cap:caps.data?.[r.symbol]}))
  const daily=(r)=>r.change
  const sorting={"Daily change":daily,"Volume":r=>r.volume,"Market cap":r=>r.cap}
  const sorted=universe.filter(r=>(r.name+" "+r.symbol).toUpperCase().includes(filter.trim().toUpperCase()))
  if(sorting[sort])sorted.sort((a,b)=>(sorting[sort](b)??-Infinity)-(sorting[sort](a)??-Infinity))
  function star(t){
    if(!watch.includes(t)&&watch.length>=26){alert("This watchlist holds 26 instruments");return}
    store({...lists,[list]:watch.includes(t)?watch.filter(a=>a!==t):[...watch,t]})
  }
  return <>
      <Box title="Global markets" area="markets" icon={Globe2} tools={<><button title="Watchlists" onClick={()=>changeAsset("Watchlists")}><Star/>{list}</button><button aria-label="Refresh markets" onClick={()=>{markets.reload();refresh()}}><RefreshCw/></button></>}>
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
    {breadth&&<Drawer title="Market breadth" close={()=>view(false)}><h3>{custom?list:asset} · 1D</h3><p>Instruments in this list only. Select a row to inspect the chart.</p>
      {["Advancers","Decliners","Flat","Unavailable"].map((n,i)=>{const data=universe.filter(r=>(r.change==null||r.stale?3:r.change>0?0:r.change<0?1:2)===i).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change))
        return <div key={n}><h4>{n} · {data.length}</h4>{data.map(r=><button className="row" key={r.symbol} onClick={()=>{choose(r.symbol);view(false)}}>{r.symbol}<code className={color(r.change)}>{pct(r.change)}</code></button>)}</div>})}
    </Drawer>}
  </>
}
