import React, {useState, useEffect, useRef} from "react"
import {createRoot} from "react-dom/client"
import {ChartNoAxesCombined, BookOpen, NotebookPen, Download, ArrowUpRight, ArrowDownRight, X, ExternalLink, Database, Table2, Search, ChevronRight} from "lucide-react"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/latin-400.css"
import s from "./atlas.module.css"
import Research from "./Research.jsx"
import {Library} from "lucide-react"

const metrics={revenue:"Revenue",operating:"Operating income",net:"Net income",margin:"Operating margin",growth:"Revenue growth"}
const colors={MSFT:"#679bff",AAPL:"#36cfa1",GOOGL:"#c299ff"}
const pages=["Peer comparison","Financial statements","Research notes","Research workspace"]
const ratio=k=>["margin","growth"].includes(k)
const fmt=(v,k)=>v==null?"—":ratio(k)?v+"%":"$"+(v/1e9).toFixed(2)+"B"
const exact=v=>"$"+v.toLocaleString("en-US")
const get=async path=>{
  const r=await fetch("/api/"+path)
  if(!r.ok) throw Error("Could not load local data")
  return r.json()
}

function Logo({ticker}){
  return <span className={s.logo}>{ticker==="MSFT"?<i/>:ticker==="AAPL"?
    <svg viewBox="0 0 24 24" width="24" fill="#edf1f7"><path d="M17 0q0 4-5 5 0-4 5-5M21 8c-5 3-3 8 1 9-4 9-6 6-10 5-4 1-6 4-10-5C-1 9 4 3 10 6q2 1 4 0 4-2 7 2"/></svg>:
    <b>G</b>}</span>
}

function Chart({data,tickers,years,metric,onPoint}){
  const [hover,setHover]=useState(null)
  const series=tickers.map(t=>({t,points:years.map(year=>data[t].rows.find(r=>r.year===year))}))
  const val=r=>r?.[metric]==null?null:Number(r[metric])/(ratio(metric)?1:1e9)
  const values=series.flatMap(a=>a.points.map(val)).filter(v=>v!=null)
  if(!values.length)return <p>No data for this period.</p>
  const low=Math.min(...values),high=Math.max(...values)
  const rough=(high-low||Math.abs(high)||1)/4
  const base=10**Math.floor(Math.log10(rough))
  const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(n=>n*base>=rough)*base
  const bottom=Math.floor(low/step)*step, count=Math.max(1,Math.ceil((high-bottom)/step))
  const x=i=>5+90*i/(years.length-1)
  const y=v=>96-90*(v-bottom)/(step*count)
  return <div className={s.chart}>
    {Array.from({length:count+1},(_,i)=>{
      const v=bottom+i*step
      return <div className={s.grid} key={i} style={{top:y(v)+"%"}}><span>{ratio(metric)?+v.toFixed(2)+"%":"$"+ +v.toFixed(2)+"B"}</span></div>
    })}
    <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      {series.map(({t,points})=><path key={t} stroke={colors[t]} fill="none" strokeWidth="2.6" vectorEffect="non-scaling-stroke"
        d={points.map((r,i)=>val(r)==null?"":(val(points[i-1])==null?"M":"L")+x(i)+" "+y(val(r))).join(" ")}/>)}
    </svg>
    {years.map((year,i)=><span className={s.year} key={year} style={{left:x(i)+"%"}}>FY{year}</span>)}
    {series.map(({t,points})=>points.map((r,i)=>val(r)!=null&&<button key={t+i} className={s.point}
      style={{left:x(i)+"%",top:y(val(r))+"%",background:colors[t]}}
      aria-label={t+" FY"+r.year+" "+fmt(r[metric],metric)}
      onMouseEnter={()=>setHover(i)} onMouseLeave={()=>setHover(null)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)}
      onClick={()=>onPoint(t,r,metric)}/>))}
    {hover!=null&&years[hover]&&<div className={s.tip} style={{left:x(hover)+"%",transform:hover>=years.length/2?"translateX(-108%)":"translateX(8%)"}}>
      FY{years[hover]}{series.map(({t,points})=><div key={t} style={{color:colors[t]}}>{t} {fmt(points[hover]?.[metric],metric)}</div>)}
    </div>}
  </div>
}

function Modal({close,children}){
  const ref=useRef()
  useEffect(()=>{ref.current.showModal()},[])
  return <dialog ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
    <section><button aria-label="Close" className={s.close} onClick={close}><X size={18}/></button>{children}</section>
  </dialog>
}

function Evidence({item,data}){
  const {t,r,k}=item,prev=data[t].rows.find(p=>p.year===r.year-1)
  const rows=k==="growth"?[r,prev]:[r]
  return <>
    <small>{t} &nbsp; / &nbsp; FY{r.year} &nbsp; / &nbsp; {ratio(k)?"Calculated":"Reported"}</small>
    <h2>{metrics[k]}</h2><strong>{ratio(k)?fmt(r[k],k):exact(r[k])}</strong>
    {k==="margin"&&<p>{exact(r.operating)} operating income ÷ {exact(r.revenue)} revenue × 100</p>}
    {k==="growth"&&<p>({exact(r.revenue)} ÷ {exact(prev.revenue)} − 1) × 100</p>}
    {rows.map(row=><article key={row.year}>
      <h3>{data[t].name} · FY{row.year} Form 10-K</h3>
      <p>Year ended {row.end} · USD<br/>{row.filed?"Filed "+row.filed:"Bundled FY"+(row.year<2023?"2023":"2025")+" filing · Income statement"}</p>
      {Object.keys(metrics).slice(0,3).map(key=><div className={s.line} key={key}>{key==="revenue"&&t==="AAPL"?"Total net sales":metrics[key]}<code>{exact(row[key])}</code></div>)}
      <a href={row.source} target="_blank" rel="noreferrer">Open SEC filing <ExternalLink size={15}/></a>
    </article>)}
  </>
}

export function App({data,initialNotes}){
  const all=Object.keys(data)
  const [page,go]=useState(0),[company,select]=useState(all[0]),[metric,change]=useState("revenue")
  const [range,setRange]=useState(5),[item,inspect]=useState(null),[search,query]=useState(null)
  const [notes,edit]=useState(initialNotes),[saved,save]=useState(initialNotes),[status,report]=useState("")
  useEffect(()=>{
    const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();inspect(null);query("")}}
    window.addEventListener("keydown",key)
    return ()=>window.removeEventListener("keydown",key)
  },[])
  const tickers=page?[company]:all
  const years=data[tickers[0]].rows.map(r=>r.year).filter(year=>tickers.every(t=>data[t].rows.some(r=>r.year===year))).slice(-range)
  const row=(t,y)=>data[t].rows.find(r=>r.year===y)
  const latest=t=>row(t,years.at(-1))
  const lines=page?Object.keys(metrics).map(k=>[company,k]):all.map(t=>[t,metric])
  function openCompany(t){select(t);go(1);query(null)}
  function csv(){
    const table=[["Ticker","Period end","Revenue USD","Operating income USD","Net income USD","Operating margin %","Revenue growth %","SEC filing"],
      ...tickers.flatMap(t=>years.map(y=>{const r=row(t,y);return [t,r.end,...Object.keys(metrics).map(k=>r[k]),r.source]}))]
    const link=document.createElement("a")
    link.href=URL.createObjectURL(new Blob([table.map(a=>a.join(",")).join("\r\n")],{type:"text/csv"}))
    link.download="atlas-"+tickers.join("-")+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  async function persist(){
    report("Saving…")
    try{
      const res=await fetch("/api/notes/"+company,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({body:notes[company]??""})})
      if(!res.ok)throw Error()
      save(prev=>({...prev,[company]:notes[company]}));report("")
    }catch{report("Save failed. Try again.")}
  }
  return <>
    <header><div className={s.brand}><svg width="32" height="30" viewBox="0 0 32 30"><path fill="#699cff" d="M0 28 15 1h3l14 27h-7L16.5 11 7 28zM11 28l5.5-10L22 28z"/></svg>ATLAS</div>
      <nav>{[ChartNoAxesCombined,BookOpen,NotebookPen,Library].map((Icon,i)=><button key={i} aria-current={page===i?"page":undefined} onClick={()=>go(i)}><Icon size={17}/>{["Compare","Financials","Notes","Research"][i]}</button>)}</nav>
      <button className={s.search} onClick={()=>query("")}><Search size={16}/>Find company<kbd>Ctrl K</kbd></button>
      <span className={s.local}><i/>Local</span>
    </header>
    <main>
      {page===3?<Research data={data}/>:<>
      <div className={s.line}><div><h1>{pages[page]}</h1><p>{page===2?"Private notes saved on this device.":"FY"+years[0]+" – FY"+years.at(-1)+"  ·  Annual results  ·  USD"}</p></div>
      {page!==2&&<button className={s.outline} onClick={csv}><Download size={16}/>Export CSV</button>}</div>
      {page!==0&&<div className={s.choices}>{all.map(t=><button key={t} aria-pressed={company===t} onClick={()=>select(t)}><Logo ticker={t}/>{data[t].name}</button>)}</div>}
      {page===2?<article><h2>{data[company].name} · Research notes</h2>
        <textarea maxLength={20000} value={notes[company]??""} placeholder="Record a thesis, open questions or filing references…" onChange={e=>edit({...notes,[company]:e.target.value})}/>
        <div className={s.line}>{status||(notes[company]===saved[company]?"Saved locally":"Unsaved changes")}<button className={s.primary} onClick={persist}>Save notes</button></div></article>:
      <>
        {!page&&<div className={s.cards}>{all.map(t=>{
          const r=latest(t),positive=Number(r.growth)>=0
          const Arrow=positive?ArrowUpRight:ArrowDownRight
          return <button key={t} onClick={()=>openCompany(t)}>
            <div className={s.identity}><Logo ticker={t}/>{data[t].name}<small>{t}</small><ChevronRight size={17}/></div>
            <div className={s.line}><strong>{fmt(r.revenue,"revenue")}</strong>{r.growth!=null&&<span style={{color:positive?"#36c98f":"#f06464"}}><Arrow size={16}/>{r.growth}%</span>}</div>
            <div className={s.line}>FY{r.year} revenue<span>YoY growth</span></div>
          </button>
        })}</div>}
        <section className={s.panel}>
          <div className={s.line}><h2>{metrics[metric]} trend</h2><div className={s.toggle}>{[3,5].map(n=><button key={n} aria-pressed={range===n} onClick={()=>setRange(n)}>{n}Y</button>)}</div></div>
          <div className={s.metrics}>{Object.entries(metrics).map(([k,v])=><button key={k} aria-pressed={metric===k} onClick={()=>change(k)}>{v}</button>)}</div>
          <Chart {...{data,tickers,years,metric}} onPoint={(t,r,k)=>inspect({t,r,k})}/>
          <div className={s.legend}>{tickers.map(t=><span key={t}><i style={{background:colors[t]}}/>{data[t].name}</span>)}</div>
        </section>
        <section className={s.panel}>
          <div className={s.line}><h2><Table2 size={18}/>{page?"Annual financials":metrics[metric]+" by company"}</h2><small>Click a value for evidence</small></div>
          <div className={s.scroll}><table><thead><tr><th>{page?"Metric":"Company"}</th>{years.map(y=><th key={y}>FY{y}</th>)}</tr></thead>
            <tbody>{lines.map(([t,k])=><tr key={t+k}><td>{page?metrics[k]:data[t].name}{!page&&<small> · {latest(t).end.slice(5)}</small>}</td>
              {years.map(y=>{const r=row(t,y);return <td key={y}><button disabled={r[k]==null} onClick={()=>inspect({t,r,k})}>{fmt(r[k],k)}</button></td>})}</tr>)}</tbody>
          </table></div>
        </section>
        <footer><Database size={14}/>SEC Form 10-K · {tickers.some(t=>latest(t).filed)?"Local snapshot":"Bundled FY2021–25 snapshot"} · Fiscal year-ends differ by company.</footer>
      </>}
      </>}
    </main>
    {item&&<Modal close={()=>inspect(null)}><Evidence item={item} data={data}/></Modal>}
    {search!=null&&<Modal close={()=>query(null)}><h2>Find company</h2><input autoFocus placeholder="Company or ticker" value={search} onChange={e=>query(e.target.value)}/>
      {all.filter(t=>(t+" "+data[t].name).toLowerCase().includes(search.trim().toLowerCase())).map(t=><button className={s.result} key={t} onClick={()=>openCompany(t)}><Logo ticker={t}/>{data[t].name} · {t}</button>)}
      {!all.some(t=>(t+" "+data[t].name).toLowerCase().includes(search.trim().toLowerCase()))&&<p>No matching company in this snapshot.</p>}
    </Modal>}
  </>
}

if(typeof document!=="undefined"){
  const root=createRoot(document.getElementById("root"))
  Promise.all([get("companies"),get("notes")]).then(([data,notes])=>root.render(<App data={data} initialNotes={notes}/>)).catch(()=>root.render(<main>Could not load ATLAS. Check the local API and reload.</main>))
}
