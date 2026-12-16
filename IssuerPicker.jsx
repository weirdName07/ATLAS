import React,{useEffect,useRef,useState} from "react"
import {ChevronDown,Search} from "lucide-react"
import {GlassMenu} from "./motion.jsx"
import {useFeed} from "./common.jsx"

export function isCompany(symbol,kind){
  return kind?kind==="EQUITY":!!symbol&&!/^\^|=|-(?:USD|EUR|INR)$/.test(symbol)
}

function CompanyList({companies,select,anchor,close}){
  const [query,type]=useState(""),[term,search]=useState("")
  const text=query.trim()
  useEffect(()=>{
    const timer=setTimeout(()=>search(text),300)
    return ()=>clearTimeout(timer)
  },[text])
  const remote=useFeed(term.length>=2?"lookup?q="+encodeURIComponent(term):null,0,[])
  const local=companies.filter(c=>(c.symbol+" "+c.name).toLowerCase().includes(text.toLowerCase()))
  const options=new Map(local.map(c=>[c.symbol,c]))
  if(text===term)for(const c of remote.data){
    if(isCompany(c.symbol,c.kind)&&!options.has(c.symbol))options.set(c.symbol,c)
  }
  const pending=term!==text||remote.loading
  function pick(symbol){select(symbol);close()}
  return <GlassMenu role="dialog" aria-label="Find financial statements" className="issuerMenu" anchor={anchor} close={close}>
    <label><Search/><input autoFocus aria-label="Find a company" placeholder="Company or ticker" maxLength={64}
      value={query} onChange={e=>type(e.target.value)}
      onKeyDown={e=>{
        if(e.key==="Enter"&&text){
          const ticker=text.toUpperCase()
          if(options.has(ticker))pick(ticker)
          else if(!pending&&options.size)pick(options.keys().next().value)
        }
      }}/></label>
    {!text&&<button onClick={()=>pick("")}>Compare market list</button>}
    {[...options.values()].map(c=><button key={c.symbol} onClick={()=>pick(c.symbol)}>
      <b>{c.symbol}</b><span>{c.name}</span><small>{c.exchange}</small>
    </button>)}
    {pending&&<small className="pendingText">Finding companies…</small>}
    {!pending&&!options.size&&text&&<small>{remote.error?"Search unavailable":"No matching companies"}</small>}
  </GlassMenu>
}

export default function IssuerPicker({companies,current,select}){
  const [open,toggle]=useState(false),anchor=useRef()
  return <>
    <button ref={anchor} className="glassTrigger issuer" aria-label="Issuer" title="Find a company or compare the market list"
      aria-haspopup="dialog" aria-expanded={open} onClick={()=>toggle(!open)}>
      <Search/><span>{current||"Companies"}</span><ChevronDown/>
    </button>
    {open&&<CompanyList {...{companies,select,anchor}} close={()=>toggle(false)}/>}
  </>
}
