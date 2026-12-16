import {GlassSelect,Handoff} from "./motion.jsx"
import React,{useState} from "react"
import {ArrowUpRight,ChartNoAxesCombined,Download} from "lucide-react"
import {Box,Drawer,date,fmt,compact,color,pct,companies,download,useFeed} from "./common.jsx"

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
