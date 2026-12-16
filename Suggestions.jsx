import React,{useEffect,useState} from "react"
import {ArrowUpRight,RefreshCw} from "lucide-react"
import {api} from "./common.jsx"

export function Suggestions({symbol,period,story,turn,fresh,active,pick}){
  const [options,set]=useState(turn?.suggestions||[])
  const [loading,wait]=useState(false),[revision,refresh]=useState(0)
  const storyId=story?.id
  // Do not send a saved conversation to the model just because History was opened.
  const automatic=!turn||fresh&&!turn.evidenceOnly&&!turn.suggestions?.length
  useEffect(()=>{
    if(!active||(!automatic&&!revision))return
    const controller=new AbortController()
    wait(true)
    const timer=setTimeout(async()=>{
      try{
        const topic={symbol,period,story:storyId}
        if(turn)topic.focus=turn.question.slice(0,120)+"\n"+turn.answer.slice(0,299)
        const data=await api("suggestions",{method:"POST",signal:controller.signal,
          headers:{"Content-Type":"application/json"},body:JSON.stringify(topic)})
        if(!controller.signal.aborted)set(data.suggestions)
      }catch{
        if(!controller.signal.aborted)set([])
      }finally{
        if(!controller.signal.aborted)wait(false)
      }
    },revision?0:650)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[symbol,period,storyId,turn,active,revision,automatic])
  return <div className="suggestions">
    <div className="suggestionHead">
      <span className={loading?"pendingText":""}>{loading?"Finding questions…":turn?"Follow up":"Suggested research"}</span>
      <button disabled={loading} onClick={()=>refresh(n=>n+1)} aria-label="Generate new suggestions" title="Generate new suggestions"><RefreshCw/></button>
    </div>
    <div className={turn?"follow":"starters"}>
      {options.map(question=><button key={question} onClick={()=>pick(question)}>{question}<ArrowUpRight/></button>)}
      {!loading&&!options.length&&<button onClick={()=>refresh(n=>n+1)}>Generate questions {story?"for this story":"about "+symbol}<ArrowUpRight/></button>}
    </div>
  </div>
}
