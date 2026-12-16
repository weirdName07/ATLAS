import {useEffect,useState} from "react"
import {api} from "./common.jsx"

// Only request the visible page. Keep received rows during an hourly refresh
// and release previous pages when switching markets or instruments.
export default function useStatements(tickers){
  const key=tickers.join(",")
  const [data,set]=useState({})
  useEffect(()=>{
    const controller=new AbortController()
    const {signal}=controller
    const names=key?key.split(","):[]
    set(prev=>Object.fromEntries(names.filter(t=>prev[t]).map(t=>[t,prev[t]])))
    if(!names.length)return
    let timer
    async function load(){
      const queue=[...names]
      async function next(){
        while(queue.length&&!signal.aborted){
          const ticker=queue.shift()
          try{
            const res=await api("statements?symbol="+encodeURIComponent(ticker),{signal})
            if(!signal.aborted)set(prev=>({...prev,[ticker]:res[ticker]||{}}))
          }catch{
            if(!signal.aborted)set(prev=>({...prev,[ticker]:{...prev[ticker],stale:true}}))
          }
        }
      }
      await Promise.all([next(),next()])
      if(!signal.aborted)timer=setTimeout(load,3600000)
    }
    timer=setTimeout(load,120)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[key])
  return data
}
