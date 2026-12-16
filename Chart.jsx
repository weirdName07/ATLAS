import {Glide,GlassMenu,Handoff,Price} from "./motion.jsx"
import React,{useEffect,useRef,useState} from "react"
import {Activity,ChartCandlestick,ChartLine,SlidersHorizontal,Pencil,Undo2,Plus,ArrowUpRight,X} from "lucide-react"
import {Box,color,pct,date,periods,useFeed,useStored} from "./common.jsx"
import Plot from "./Plot.jsx"

const label=p=>p.toUpperCase().replace("MO","M")

export default function MarketChart({symbol,period,range,stock,failed,snapshot,clear}){
  const [type,change]=useStored("atlas-type","Candles"),[studies,show]=useStored("atlas-studies",{Volume:true,Events:true})
  const [menu,toggle]=useState(""),[tool,pencil]=useState(""),[drawings,set]=useStored("atlas-lines",{})
  const [compare,add]=useState([]),[query,input]=useState("")
  const key=symbol+period
  const peers=compare.filter(t=>t!==symbol)
  const path=i=>peers[i]?"chart?symbol="+encodeURIComponent(peers[i])+"&period="+period:null
  const first=useFeed(path(0),60000),second=useFeed(path(1),60000)
  const others=snapshot||!stock?.points?.[0]?.[1]?[]:[first.data,second.data].filter(x=>x?.points?.[0]?.[1])
  const annotations=drawings[key]||[],mark=items=>set({...drawings,[key]:items})
  const anchor=useRef()
  const pop=id=>e=>{anchor.current=e.currentTarget;toggle(menu===id?"":id)}
  useEffect(()=>{toggle("");pencil("")},[key])
  return <Box title="Price chart" area="price" icon={Activity} tools={<>
    <button title="Compare percentage performance" onClick={pop("compare")}><Plus/>Compare</button>
    <button title="Indicators" onClick={pop("studies")}><SlidersHorizontal/>Studies</button>
    <button title="Drawing tools" disabled={!!others.length} onClick={pop("draw")}><Pencil/>Draw</button>
    <button title="Undo drawing" disabled={!annotations.length} onClick={()=>mark(annotations.slice(0,-1))}><Undo2/></button></>}>
    {menu&&<GlassMenu key={menu} className="popover" anchor={anchor} close={()=>toggle("")}><div className="row"><b>{menu==="studies"?"Indicators":menu==="compare"?"Compare % from first close":"Drawing tools"}</b><button onClick={()=>toggle("")}><X/></button></div>
      {menu==="studies"&&["Volume","MA 20","MA 50","RSI","MACD","Events"].map(k=><label key={k}><input type="checkbox" checked={!!studies[k]} onChange={()=>show({...studies,[k]:!studies[k]})}/>{k}</label>)}
      {menu==="draw"&&["Trendline","Support","Resistance","Event"].map(k=><button key={k} onClick={()=>{pencil(k);toggle("")}}>{k}</button>)}
      {menu==="compare"&&<form onSubmit={e=>{e.preventDefault();const t=query.trim().toUpperCase();if(t&&t!==symbol&&!peers.includes(t)){add([...peers,t].slice(-2));input("");toggle("")}}}>
        <input autoFocus required maxLength={19} value={query} onChange={e=>input(e.target.value)} placeholder="Ticker, e.g. ^GSPC"/><button>Add ticker</button></form>}
    </GlassMenu>}
    <div className="chartTop"><Glide className="switch">{(periods.includes(period)?periods:[...periods,period]).map(p=><button key={p} aria-pressed={period===p} onClick={()=>range(p)}>{label(p)}</button>)}</Glide>
      <button disabled={!!others.length} title="Change chart type" onClick={()=>change(type==="Candles"?"Line":"Candles")}>{type==="Candles"&&!others.length?<ChartCandlestick/>:<ChartLine/>}{others.length?"Relative":type}</button></div>
    {!snapshot&&peers.length>0&&<div className="peerChips">{peers.map((t,i)=><button key={t} onClick={()=>add(peers.filter(v=>v!==t))}>{t} {([first,second][i].data?.stale||[first,second][i].error)?"unavailable":""}<X/></button>)}<small>Each series starts at 0%</small></div>}
    {tool&&<button className="accent" onClick={()=>pencil("")}>{tool} · {tool==="Trendline"?"pick two points":"pick a level"} <X/></button>}
    <Handoff className="chartBody" pending={!stock&&!failed} kind="chart">
    {stock?.points?.length?<><div className="chartQuote"><div><b>{symbol}</b> {stock.name} · {stock.exchange}</div>
      <Price as="strong" key={symbol} value={stock.price}/> {stock.currency} <b className={color(stock.change)}>{pct(stock.change)} {period==="1d"?"1D":label(period)}</b>
      <a href={stock.url} target="_blank" rel="noreferrer"><ArrowUpRight/></a></div>
      <Plot {...{stock,period,type,studies,others,tool,setTool:pencil,annotations,mark,snapshot}}/>
      {snapshot?<button className="accent" onClick={clear}>Cited snapshot · Return to current chart <X/></button>:
        <footer>{stock.stale||failed?"Cached · ":""}{stock.daily?"5D daily series · ":""}{period==="1d"?"1D vs previous close":label(period)+" vs first plotted close"} · {date(stock.timestamp,true)} · Yahoo Finance · May be delayed</footer>}</>:<div className="empty">No chart available</div>}
    </Handoff>
  </Box>
}
