import React,{useState,useEffect} from "react"
import {Minimize2,Maximize2} from "lucide-react"
import {hosted,browserRecord} from "./connection.mjs"
const api=async(path,opts)=>{
  if(hosted&&/^(notes|chats)(\/|$)/.test(path))return browserRecord(path,opts)
  const res=await fetch("/api/"+path,opts)
  if(!res.ok)throw Error("Request failed ("+res.status+")")
  return res.json()
}
const fmt=(x,n=2)=>x==null?"—":x.toLocaleString("en-US",{minimumFractionDigits:n,maximumFractionDigits:n})
const priceFmt=v=>fmt(v,v!=null&&Math.abs(v)<10?5:2)
const date=(ts,full=false)=>ts?new Date(ts*1000).toLocaleString("en-GB",{...(full?{month:"short",day:"2-digit"}:{}),hour:"2-digit",minute:"2-digit"}):"—"
const pct=n=>n==null?"—":(n>0?"+":"")+fmt(n)+"%"
const color=n=>n==null?"":n<0?"down":"up"
const periods=["1d","5d","1mo","3mo","6mo","1y","5y","10y","max"]
const companies={MSFT:"Microsoft",GOOGL:"Alphabet",AAPL:"Apple"}
const metrics={revenue:"Revenue",operating:"Operating income",net:"Net income",margin:"Operating margin",growth:"Revenue growth"}
const amount=(r,k)=>r[k]==null?"—":typeof r[k]==="string"?r[k]+"%":"$"+fmt(r[k]/1e9)+"B"

function useFeed(path,ms,initial=null){
  const [state,set]=useState({path,data:initial,loading:!!path}),[version,retry]=useState(0)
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
  return {...(state.path===path?state:{data:initial,loading:!!path}),reload:()=>retry(n=>n+1)}
}

function Box({title,icon:Icon,tools,area,children,inactive=false}){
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
  return <section inert={inactive} tabIndex={-1} className={"box "+area+(big&&!inactive?" expanded":"")}>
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


export {api,fmt,priceFmt,date,pct,color,periods,companies,useFeed,Box,Line}
export const compact=n=>n==null?"—":new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(n)
export function useStored(key,start){
  const [value,set]=useState(()=>{try{return JSON.parse(localStorage.getItem(key))??start}catch{return start}})
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{console.warn("Local settings unavailable")}},[key,value])
  return [value,set]
}
export function download(name,body){
  const a=document.createElement("a")
  a.href=URL.createObjectURL(new Blob([body],{type:"text/plain;charset=utf-8"}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
export function Drawer({title,close,children}){
  const ref=React.useRef()
  useEffect(()=>{ref.current.showModal()},[])
  return <dialog className="drawer" ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><div className="drawerhead"><h2>{title}</h2><button onClick={close} aria-label="Close drawer">✕</button></div>{children}</div>
  </dialog>
}
