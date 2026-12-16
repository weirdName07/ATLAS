import React,{useState} from "react"
import {Trash2,X} from "lucide-react"
import {GlassMenu} from "./motion.jsx"
import {api,useFeed} from "./common.jsx"

export default function ChatHistory({anchor,current,load,close}){
  const history=useFeed("chats",0,[])
  const [target,confirm]=useState(null),[error,fail]=useState(""),[pending,wait]=useState(false)
  async function remove(){
    wait(true)
    try{
      await api("chats/"+target.id,{method:"DELETE"})
      if(current===target.id)load(null)
      else {confirm(null);history.reload()}
    }catch{fail("Couldn't delete this chat. Try again.")}
    finally{wait(false)}
  }
  function select(chat){
    if(!pending){fail("");confirm(chat)}
  }
  return <GlassMenu className="history" anchor={anchor} close={close}>
    <div>Saved chats<button aria-label="Close history" onClick={close}><X/></button></div>
    {history.data.map(chat=><div className="historyRow" key={chat.id}
      onContextMenu={e=>{e.preventDefault();select(chat)}}>
      {target?.id===chat.id?<>
        <span>Delete “{chat.title}”?</span>
        <button disabled={pending} onClick={()=>select(null)}>Cancel</button>
        <button disabled={pending} className="down" onClick={remove}>Delete</button>
      </>:<>
        <button aria-pressed={current===chat.id} disabled={pending} onClick={()=>load(chat.id)}><span>{chat.title}</span></button>
        <button disabled={pending} aria-label={"Delete "+chat.title} title="Delete chat" onClick={()=>select(chat)}><Trash2/></button>
      </>}
    </div>)}
    {!history.data.length&&<small className={history.loading?"pendingText":""}>{history.loading?"Loading chats…":history.error?"Couldn't load history.":"No conversations yet"}</small>}
    {error&&<small role="alert">{error}</small>}
  </GlassMenu>
}
