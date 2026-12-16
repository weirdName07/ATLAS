import {useEffect,useState} from "react"
import {mergeQuote,subscribeQuotes,tickTime} from "./quotes.mjs"
import {hosted} from "./connection.mjs"

export default function useTicks(symbols){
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
