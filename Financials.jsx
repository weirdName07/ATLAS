import {GlassSelect,Handoff} from "./motion.jsx"
import React,{useState,useEffect} from "react"
import {ArrowUpRight,ChartNoAxesCombined,ChevronLeft,ChevronRight,Download} from "lucide-react"
import {Box,Drawer,fmt,compact,color,pct,download} from "./common.jsx"

import IssuerPicker,{isCompany} from "./IssuerPicker.jsx"
import "./financials.css"
import useStatements from "./useStatements.jsx"

const pageSize=6
const labels={revenue:"Revenue",growth:"YoY growth",margin:"Op. margin",grossMargin:"Gross margin",ebitda:"EBITDA",operating:"Op. income",net:"Net income",fcf:"Free cash flow"}
const shortLabels={revenue:"Rev.",growth:"YoY",margin:"Op. %",grossMargin:"Gross %",ebitda:"EBITDA",operating:"Op. inc.",net:"Net inc.",fcf:"FCF"}
const formulas={margin:["Operating income ÷ revenue × 100","operating","revenue"],growth:["Change in revenue ÷ prior year revenue × 100","revenue","prior"],grossMargin:["Gross profit ÷ revenue × 100","gross","revenue"],fcf:["Operating cash flow − purchases of property, plant and equipment","cashflow","capex"],ebitda:["Net income + interest expense + income tax + depreciation and amortization","net","interest","tax","da"]}
const operatingOnly=r=>r.inputs?.revenue?.[0]?.tag==="OperatingRevenue"
const currency=r=>r.currency||"USD"
const period=r=>r.year?"FY"+String(r.year).slice(-2)+(r.quarter?" Q"+r.quarter:""):r.end.slice(0,7)
const ending=(r,quarter)=>r.end.slice(0,4)+(quarter?" Q"+Math.ceil(Number(r.end.slice(5,7))/3):"")
function metric(row,k){
  const v=row?.[k]
  if(v==null)return "—"
  return k==="growth"?pct(+v):typeof v==="string"?v+"%":(currency(row)==="USD"?"$":"")+compact(v)
}
function Detail({item,close}){
  const {t,row:r,k}=item
  const unit=currency(r)
  const [formula,...inputs]=r.inputs[k]?["Reported "+unit,k]:formulas[k]||["Reported "+unit,k]
  const keys=[...new Set(inputs.flatMap(a=>a==="gross"&&!r.inputs.gross?["revenue","cost"]:a==="da"&&!r.inputs.da?["depreciation","amortization"]:[a]))]
  return <Drawer title={t+" · "+r.end} close={close}>
    <small>{k==="revenue"&&operatingOnly(r)?"Operating revenue":labels[k]} · {period(r)} · {unit}</small>
    <h3>{metric(r,k)}</h3><p>{formula}</p>
    {operatingOnly(r)&&<p>Only operating revenue was supplied. Growth and margins use that basis.</p>}
    {k==="grossMargin"&&!r.inputs.gross&&<p>Gross profit calculated as revenue less cost of revenue.</p>}
    {keys.map(a=><div key={a} className="inputRow"><b>{a} · {r[a]!=null?unit+" "+fmt(r[a],0):"Unavailable"}</b>
      {r.inputs[a]?.map((v,i)=><div key={i}><p>{v.tag}</p><code>{i?"Subtract ":""}{unit} {fmt(v.value,0)}</code><small>{v.start?v.start+" – ":"Period ending "}{v.end}</small>
      <a href={v.url} target="_blank" rel="noreferrer">{v.filed?"SEC filing · "+v.filed:r.provider} <ArrowUpRight/></a></div>)}</div>)}
  </Drawer>
}
export function Financials({symbol,kind,prices={},selected=[],choose}){
  const [quarter,change]=useState(false),[focus,set]=useState(""),[item,inspect]=useState(null)
  const [target,filter]=useState(""),[page,move]=useState(0)
  const group=selected.join(",")
  const symbols=[...new Set([symbol,...selected])].filter(t=>isCompany(t,t===symbol?kind:prices[t]?.kind))
  const companies=symbols.map(t=>({symbol:t,name:prices[t]?.name||"",exchange:prices[t]?.exchange}))
  const pages=Math.ceil(symbols.length/pageSize)
  const index=page<pages?page:0
  const current=focus===symbol?focus:""
  const visible=current?[current]:symbols.slice(index*pageSize,(index+1)*pageSize)
  const data=useStatements(visible)
  const rows=t=>data[t]?.[quarter?"quarters":"rows"]||[]
  const pending=visible.some(t=>!data[t])
  const periods=[...new Set(visible.flatMap(t=>rows(t).map(r=>ending(r,quarter))))].sort().reverse()
  const list=current?rows(current).map(r=>({...r,t:current})).reverse():visible.map(t=>{
    const row=target?rows(t).findLast(r=>ending(r,quarter)===target):rows(t).at(-1)
    return row?{...row,t}:{t}
  })
  const available=list.filter(r=>r.end)
  const keys=Object.keys(labels)
  const units=new Set(available.map(currency))
  const source=[...new Set(available.map(r=>r.provider||"SEC"))].join(" + ")
  const hasOperating=available.some(operatingOnly)
  useEffect(()=>{move(0);filter("")},[symbol,group])
  useEffect(()=>{if(focus!==symbol)set("")},[symbol])
  function select(t){
    set(t);filter("");move(0)
    if(t&&symbol!==t)choose(t)
  }
  function csv(){
    const header=["Ticker","Period","End date","Currency","Revenue basis",...Object.values(labels),"Provider","Source"]
    const lines=available.map(r=>[r.t,period(r),r.end,currency(r),r.inputs?.revenue?.[0]?.tag,...keys.map(k=>r[k]),r.provider||"SEC",r.source])
    download("atlas-"+(quarter?"quarterly":"annual")+".csv",[header,...lines].map(a=>a.join(",")).join("\n"))
  }
  return <Box title="Financials" area="facts" icon={ChartNoAxesCombined} tools={<>
    <IssuerPicker {...{companies,current,select}}/>
    <GlassSelect aria-label="Frequency" value={quarter?"quarters":"rows"} onChange={e=>{change(e.target.value==="quarters");filter("")}}>
      <option value="rows">Annual</option><option value="quarters">Quarterly</option>
    </GlassSelect>
    {!current&&<GlassSelect aria-label="Period ending" value={target} onChange={e=>filter(e.target.value)}>
      <option value="">Latest</option>{periods.map(p=><option key={p}>{p}</option>)}
    </GlassSelect>}
    <button title="Export visible statement" onClick={csv} disabled={!available.length}><Download/></button></>}>
    <Handoff key={[current,group,index,symbol,quarter,target].join(":")} className="scroll" pending={pending&&!available.length} kind="table">
      {list.length?<table><thead><tr><th>{current?"Period":"Issuer"}</th>{!current&&<th>Ending</th>}
        {units.size>1&&<th>CCY</th>}{keys.map(k=><th key={k} title={labels[k]} aria-label={labels[k]}><span>{labels[k]}</span><span>{shortLabels[k]}</span></th>)}</tr></thead><tbody>
        {list.map(r=><tr key={r.t+(r.end||"")+currency(r)} className={r.t===symbol&&(!current||r===list[0])?"selected":""}>
          <td><button title={current?"Back to companies":"View "+r.t+" history"} onClick={()=>select(current?"":r.t)}>{current?period(r):r.t}</button></td>
          {!r.end?<td colSpan={keys.length+1+(units.size>1?1:0)} className="missing">
            {!data[r.t]?"Loading…":data[r.t].stale&&!rows(r.t).length?"Source unavailable":target?"No report for this period":"No comparable statements"}
          </td>:<>
            {!current&&<td title={r.end}>{r.end.slice(0,7)}</td>}
            {units.size>1&&<td>{currency(r)}</td>}
            {keys.map(k=><td key={k}><button disabled={r[k]==null}
              className={r[k]!=null&&(k==="growth"||k==="grossMargin"||k==="margin"||+r[k]<0)?color(+r[k]):""}
              title={(k==="revenue"&&operatingOnly(r)?"Operating revenue":labels[k])+" · "+currency(r)+" · "+r.end+" · "+(r.provider||"SEC")}
              onClick={()=>inspect({t:r.t,row:r,k})}>{metric(r,k)}{k==="revenue"&&operatingOnly(r)?"*":""}</button></td>)}
          </>}
        </tr>)}
      </tbody></table>:<div className="empty">{current?"No "+(quarter?"quarterly":"annual")+" statements for "+current:"Find a company to see its financials."}</div>}
    </Handoff>
    <footer>
      {current&&<button onClick={()=>select("")}><ChevronLeft/>Companies</button>}
      <span title="Ending dates use the calendar year and quarter. Select a value for its source.">{source||"Company reports"}{units.size===1?" · "+[...units][0]:""}{hasOperating?" · * Operating revenue":""}{visible.some(t=>data[t]?.stale&&rows(t).length)?" · Cached":""}</span>
      {!current&&pages>1&&<div>
        <button aria-label="Previous companies" disabled={index===0} onClick={()=>{move(index-1);filter("")}}><ChevronLeft/></button>
        {index+1} / {pages}
        <button aria-label="Next companies" disabled={index===pages-1} onClick={()=>{move(index+1);filter("")}}><ChevronRight/></button>
      </div>}
    </footer>
    {item&&<Detail item={item} close={()=>inspect(null)}/>}
  </Box>
}
