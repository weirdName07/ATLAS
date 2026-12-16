import {Glide,GlassMenu,Handoff,Price} from "./motion.jsx"
import React,{useEffect,useRef,useState} from "react"
import {Activity,ChartCandlestick,ChartLine,SlidersHorizontal,Pencil,Undo2,Plus,ArrowUpRight,X} from "lucide-react"
import {Box,fmt,compact,color,pct,date,priceFmt,periods,useFeed,useStored} from "./common.jsx"
import {sma,rsi,macd,relative,align,clusterEvents} from "./study.mjs"

const ink=["#5ba6ff","#c69aff","#f6c562"],teal="#32d5a1",red="#fa6977"
const label=p=>p.toUpperCase().replace("MO","M")
const day=(ts,period)=>["1d","5d"].includes(period)?date(ts,period==="5d"):new Date(ts*1000).toLocaleDateString("en-GB",{month:"short",...(period.endsWith("y")||period==="max"?{year:"2-digit"}:{day:"numeric"})})
function path(values,x,y){
  return values.map((v,i)=>v==null?"":(values[i-1]==null?"M":"L")+x(i)+","+y(v)).join("")
}
function Plot({stock,period,studies,type,others,tool,setTool,annotations,mark,snapshot}){
  const ref=useRef()
  const [[width,height],resize]=useState([760,340])
  const [pointer,move]=useState(null),[anchor,start]=useState(null)
  useEffect(()=>{
    const obs=new ResizeObserver(([e])=>resize([e.contentRect.width,e.contentRect.height]))
    obs.observe(ref.current);return ()=>obs.disconnect()
  },[])
  useEffect(()=>{start(null);move(null)},[tool,stock.symbol,period])
  const points=stock.points,all=points.map(p=>p[1]),n=all.length
  const map=new Map(stock.candles?.map(c=>[c[0],c]))
  const bars=points.map(([t])=>map.get(t))
  const compare=others.length>0
  const series=compare?[relative(points).map(p=>p[1]),...others.map(o=>align(points,relative(o.points)))]:[all]
  const candles=!compare&&type==="Candles"&&bars.some(c=>c?.[1]!=null)
  const volume=studies.Volume&&bars.some(c=>c?.[5]>0),volMax=Math.max(1,...bars.map(c=>c?.[5]||0))
  const w=Math.max(100,width-84),h=Math.max(92,height-28),left=8
  const extra=["RSI","MACD"].filter(s=>studies[s]),slot=h/(4+extra.length)
  const top=7,base=h-extra.length*slot-(volume?slot*.63:0)
  const prices=series.flat().filter(Number.isFinite)
  if(candles)prices.push(...bars.flatMap(c=>c?[c[2],c[3]]:[]).filter(Number.isFinite))
  const low=Math.min(...prices),high=Math.max(...prices),pad=(high-low||1)*.09
  const floor=low-pad,ceil=high+pad
  const x=i=>left+(i+.5)*w/n,y=v=>top+(ceil-v)/(ceil-floor)*(base-top)
  const val=v=>compare?fmt(v)+"%":priceFmt(v)
  const lastBar=bars.findLastIndex(c=>c?.[1]!=null)
  const current=Math.min(pointer?.i??(!compare&&lastBar>=0?lastBar:n-1),n-1),c=bars[current],stamp=points[current]?.[0]
  const thick=Math.max(.7,Math.min(14,w/n*.67))
  const at=t=>{const i=points.findIndex(p=>p[0]>=t);return i<0?n-1:i}
  const visible=t=>t>=points[0][0]-86400&&t<=points.at(-1)[0]
  const events=!compare&&studies.Events?clusterEvents((stock.annotations||[]).filter(e=>visible(e.time)),t=>x(at(t))):[]
  const coord=e=>{
    const r=ref.current.getBoundingClientRect()
    const i=Math.max(0,Math.min(n-1,Math.floor((e.clientX-r.left-left)/w*n)))
    return {i,t:points[i][0],v:ceil-(e.clientY-r.top-top)*(ceil-floor)/(base-top)}
  }
  function draw(e){
    if(!tool||compare)return
    const p=coord(e)
    if(y(p.v)>base)return
    if(tool==="Trendline"&&!anchor){start(p);return}
    let note=""
    if(tool==="Event"){note=window.prompt("Event label")?.trim().slice(0,70);if(!note)return}
    mark([...annotations,{kind:tool,a:anchor||p,b:p,note}])
    start(null);setTool("")
  }
  const priceLine=(v,stroke,key)=> <path key={key} d={path(v,x,y)} stroke={stroke} strokeWidth="1.8" fill="none"/>
  const osc=macd(all)
  return <>
    <div className="ohlc">{!pointer&&current<n-1?"Last bar · ":""}{day(stamp,stock.daily?"1mo":period)} {compare?series.map((a,i)=><span key={i} style={{color:i?ink[i-1]:teal}}>{[stock,...others][i].symbol} {pct(a[current])}</span>):<>
      {["O","H","L","C"].map((k,j)=><span key={k}>{k} <b>{priceFmt(j===3?all[current]:c?.[j+1])}</b></span>)}<span>Vol <b>{compact(c?.[5])}</b></span>
      {[20,50].map((n,i)=>studies["MA "+n]&&<span key={n} style={{color:ink[i]}}>MA{n} {priceFmt(sma(all,n)[current])}</span>)}</>}</div>
    <div ref={ref} className="canvas" onPointerMove={e=>move(coord(e))} onPointerLeave={()=>move(null)} onClick={draw}>
      <svg width="100%" height="100%">
        {Array.from({length:5},(_,i)=>{const p=ceil-(ceil-floor)*i/4;return <g key={i}>
          <path d={"M8 "+y(p)+"h"+w} stroke="#253140" strokeDasharray="3 4"/>
          <text x={w+15} y={y(p)+4}>{val(p)}</text></g>})}
        {Array.from({length:width<490?3:5},(_,i)=>{const k=Math.round(i*(n-1)/(width<490?2:4));return <g key={i}>
          <path d={"M"+x(k)+" 6V"+h} stroke="#202b39"/>
          <text x={x(k)} y={h+18} textAnchor={i===0?"start":k===n-1?"end":"middle"}>{day(points[k][0],stock.daily?"1mo":period)}</text></g>})}
        {volume&&bars.map((bar,i)=>bar?.[5]>0?<rect key={i} x={x(i)-thick/2} width={thick} y={base+slot*.63*(1-bar[5]/volMax)} height={slot*.63*bar[5]/volMax} fill={bar[4]>=bar[1]?teal:red} opacity=".4"/>:null)}
        {candles?bars.map((bar,i)=>{
          if(!bar||bar.slice(1,5).some(v=>v==null))return <circle key={i} cx={x(i)} cy={y(all[i])} r="2.5" fill={teal}/>
          const [,o,hi,lo,cl]=bar,fill=cl>=o?teal:red
          return <g key={i}><line stroke={fill} x1={x(i)} x2={x(i)} y1={y(hi)} y2={y(lo)}/>
            <rect x={x(i)-thick/2} width={thick} y={y(Math.max(cl,o))} height={Math.max(1,Math.abs(y(cl)-y(o)))} fill={fill}/></g>
        }):series.map((v,i)=>priceLine(v,i?ink[i-1]:teal,i))}
        {!compare&&[20,50].map((k,i)=>studies["MA "+k]&&priceLine(sma(all,k),ink[i],k))}
        {extra.map((key,j)=>{
          const a=key==="RSI"?rsi(all):osc.line
          const b=key==="RSI"?[]:osc.signal
          const vals=[0,...a,...b].filter(Number.isFinite),mx=key==="RSI"?100:Math.max(...vals),mn=Math.min(...vals)
          const offset=h-slot*(extra.length-j),pos=v=>offset+6+(mx-v)/(mx-mn||1)*(slot-12)
          return <g key={key}><path stroke="#293341" d={"M8 "+offset+"h"+w}/>
            {(key==="RSI"?[30,70]:[0]).map(p=><path key={p} d={"M8 "+pos(p)+"h"+w} stroke="#3e4959" strokeDasharray="3 3"/>)}
            <path d={path(a,x,pos)} stroke="#b8a1ff" fill="none" strokeWidth="1.5"/>
            <path d={path(b,x,pos)} stroke="#ffb858" fill="none" strokeWidth="1.5"/>
            <text x="11" y={offset+13}>{key} {a[current]==null?"· insufficient bars":fmt(a[current],3)} {b[current]!=null?" / "+fmt(b[current],3):""}</text></g>
        })}
        {events.map(({center,items},i)=><g key={i}>
          <title>{items.map(e=>new Date(e.time*1000).toLocaleDateString()+" · "+e.label).join("\n")}</title>
          <circle cx={center} cy={base-9} r="9" stroke="#a0753c" fill="#33291e"/>
          <text x={center} y={base-6} textAnchor="middle" style={{fill:"#ffc777",stroke:"none"}}>{items.length>1?items.length:items[0].label[0]}</text>
        </g>)}
        {!compare&&annotations.filter(a=>visible(a.a.t)).map(({a,b,kind,note},i)=>{
          const stroke=kind==="Support"?teal:kind==="Resistance"?red:"#ffbd65"
          const trend=kind==="Trendline"
          return note?<g key={i}><circle cx={x(at(a.t))} cy={y(a.v)} r="4" fill={stroke}/><text x={x(at(a.t))} y={y(a.v)-9} textAnchor={at(a.t)>n/2?"end":"start"}>{note}</text></g>:
            <line key={i} x1={trend?x(at(a.t)):left} x2={trend?x(at(b.t)):left+w} y1={y(a.v)} y2={y(b.v)} stroke={stroke} strokeWidth="1.6" strokeDasharray={trend?"":"6 3"}/>
        })}
        {anchor&&pointer&&<line x1={x(anchor.i)} y1={y(anchor.v)} x2={x(pointer.i)} y2={y(pointer.v)} stroke="#ffbd65"/>}
        {snapshot&&!compare&&[all.indexOf(Math.max(...all)),all.indexOf(Math.min(...all)),n-1].map((k,i)=><g key={i}><circle cx={x(k)} cy={y(all[k])} r="5" fill="#ffb657"/><text x={x(k)} y={y(all[k])+(i===1?-10:14)} textAnchor={k>n/2?"end":"start"}>{["High","Low","Last"][i]} {val(all[k])}</text></g>)}
        {pointer&&<path stroke="#a0aec0" strokeDasharray="3 3" d={"M"+x(current)+" 4V"+h+"M8 "+y(pointer.v)+"h"+w}/>}
        <rect x={w+10} y={y(series[0].at(-1))-9} width="70" height="18" rx="3" fill="#174f46"/><text x={w+13} y={y(series[0].at(-1))+4} style={{fill:"#abffe1"}}>{val(series[0].at(-1))}</text>
      </svg>
    </div>
  </>
}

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
