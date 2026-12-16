import {GlassSelect,Handoff} from "./motion.jsx"
import React,{useState} from "react"
import {ArrowUpRight,Bookmark,MessageSquare,Newspaper,RefreshCw} from "lucide-react"
import {Box,Drawer,date,useFeed} from "./common.jsx"

export function rankStory(item,symbol,name){
  const text=item.title.toLowerCase()
  const direct=[name?.split(" ")[0],symbol.split(/[.=^-]/)[0],symbol==="GOOGL"?"google":"",symbol==="GC=F"?"gold":""].filter(w=>w?.length>=3)
  const tag=direct.some(w=>text.includes(w.toLowerCase()))
  const macro=/central bank|inflation|federal reserve|interest rate|dollar|yield|fed |currency/.test(text)
  const related=macro&&["GC=F","SI=F","^TNX","^IRX","^FVX","^TYX"].includes(symbol)||macro&&symbol.endsWith("=X")||
    ["BZ=F","CL=F"].includes(symbol)&&/crude|oil|opec/.test(text)
  const breaking=/\bbreaking\b|^urgent\b/.test(text)
  const pos=/\b(gains?|jumps?|rises?|surges?|soars?|rally|beats?|recovery|upgrades?)\b/.test(text)
  const neg=/\b(loss|slips?|falls?|declines?|plunges?|drops?|cuts?|crisis|downgrades?)\b/.test(text)
  const tone=pos===neg?"Neutral":pos?"Positive":"Negative"
  const score=+tag*10+Number(related)*5+Number(breaking)*7+Number(macro||/earnings|tariff|sanction|recession|war|policy/.test(text))*2
  return {...item,score,tone,breaking,tag:tag?symbol:related?"Macro":""}
}
function Publisher({n}){
  const [missing,set]=useState(false)
  const url=new URL(n.url)
  return <>{missing?<b>{n.publisher[0]}</b>:<img width="14" height="14" loading="lazy" referrerPolicy="no-referrer" alt="" src={"https://"+url.hostname+"/favicon.ico"} onError={()=>set(true)}/>}<b>{n.publisher}</b></>
}
export function Article({item,close,ask,save}){
  const feed=useFeed("story/"+item.id,0)
  const body=feed.data?.paragraphs
  return <Drawer title="News wire" close={close}>
    <small>{item.publisher} · {date(item.time,true)}</small><h3>{item.title}</h3>
    <div className="actions"><button onClick={()=>{close();ask(item)}}><MessageSquare/>Discuss</button><button onClick={()=>save(item)}><Bookmark/>Save</button>
    <a href={item.url} target="_blank" rel="noreferrer">Publisher<ArrowUpRight/></a></div>
    <Handoff className="reader" pending={!feed.data&&!feed.error}>{body?.length?body.map((p,i)=><p key={i}>{p}</p>):<><small>Only the publisher preview is available</small><p>{item.summary}</p></>}</Handoff>
  </Drawer>
}
export function News({feed,ask,symbol,name,open}){
  const [filter,set]=useState(""),[rank,sort]=useState(true)
  const items=React.useMemo(()=>feed.data?.items.filter(x=>!filter||x.topic===filter).map(n=>rankStory(n,symbol,name))
    .sort((a,b)=>rank?b.score-a.score||b.time-a.time:b.time-a.time),[filter,rank,symbol,name,feed.data])
  return <Box title="News wire" area="news" icon={Newspaper} tools={<>
    <GlassSelect aria-label="News category" value={filter} onChange={e=>set(e.target.value)}><option value="">All topics</option>{feed.data?.topics?.map(n=><option key={n}>{n}</option>)}</GlassSelect>
    <button aria-label="Toggle relevance ranking" onClick={()=>sort(!rank)}>{rank?"Ranked":"Latest"}</button><button aria-label="Refresh news" onClick={feed.reload}><RefreshCw/></button></>}>
    <Handoff className="scroll" key={symbol+filter+rank} pending={feed.loading} kind="news">{!items?.length&&<div className="empty">No stories</div>}
      {items?.slice(0,100).map(n=><div className="story" key={n.url}><div><Publisher n={n}/><time>{date(n.time,true)}</time>
        <button title="Discuss in chat" onClick={()=>ask(n)}><MessageSquare/></button></div>
        <button className="headline" onClick={()=>open(n)}>{n.title}</button>
        <div className="tags">{n.breaking&&<b className="down">BREAKING</b>}{n.tag&&<b>{n.tag}</b>}<span>{n.topic}</span>
        <span title="Headline wording only" className={n.tone==="Positive"?"up":n.tone==="Negative"?"down":""}>{n.tone}</span></div></div>)}</Handoff>
    <footer>2 min · Tone from wording · {rank?symbol+" relevance":"Newest first"}{feed.error||Object.values(feed.data?.feeds||{}).some(f=>f.stale)?" · Partial feed":""}</footer>
  </Box>
}
