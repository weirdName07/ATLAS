import {createStore,get,set,setMany,keys,getMany,delMany} from "idb-keyval"

export const hosted=typeof location!=="undefined"&&!["127.0.0.1","localhost","[::1]"].includes(location.hostname)
let store
const workspace=()=>store??=createStore("atlas-workspace","records")

// Avoid loading chart snapshots for every chat when listing conversation titles.
export async function browserRecord(path,opts={}){
  if(path==="chats"||path==="notes"){
    const prefix=path==="chats"?"title:":"note:"
    const names=(await keys(workspace())).filter(k=>k.startsWith(prefix))
    const values=await getMany(names,workspace())
    if(path==="chats")return values.filter(Boolean).sort((a,b)=>b.updated-a.updated)
    return Object.fromEntries(names.map((k,i)=>[k.slice(prefix.length),values[i]]))
  }
  if(path.startsWith("chats/")){
    const id=path.slice(6)
    if(opts.method==="DELETE")return delMany(["title:"+id,"thread:"+id],workspace())
    const record=await get("thread:"+id,workspace())
    if(record?.gzip){
      const stream=new Blob([record.gzip]).stream().pipeThrough(new DecompressionStream("gzip"))
      return new Response(stream).json()
    }
    return record||[]
  }
  if(path.startsWith("notes/")&&opts.method==="PUT"){
    const {body}=JSON.parse(opts.body)
    await set("note:"+decodeURIComponent(path.slice(6)),body,workspace())
    return {body}
  }
  throw Error("Unknown browser record")
}

export function retryable(turn){
  return Boolean(turn.evidenceOnly||turn.gatewayIssue||/^(AI access denied|Assistant unavailable|No coverage|Chart analysis|Unverified answer)\b/.test(turn.route))
}

const chartPeriod=t=>t.period??t.refs?.find(r=>r.chart)?.chart.period

export function retryQuestion(turns,index,period){
  const turn=turns[index]
  return hostedQuestion(turn.question,turn.symbol,chartPeriod(turn)??period,turn.story,turns.slice(0,index))
}

export function hostedQuestion(question,symbol,period,story,previous){
  return {question,symbol,period,story:story?.id,history:previous.slice(-4).map(t=>({
    question:t.question,answer:retryable(t)?"":t.answer.slice(0,600),symbol:t.symbol,story:t.story?.id,
    period:chartPeriod(t)
  }))}
}

export async function saveThread(id,turns,revision){
  const last=turns.at(-1)
  const old=await get("title:"+id,workspace())
  const title=old?.title??((revision?"Revision · ":"")+(last.story?.title||last.question).slice(0,75))
  // Keep existing uncompressed threads readable, and compress only when it saves space.
  let record=turns
  if(globalThis.CompressionStream&&globalThis.DecompressionStream){
    const blob=new Blob([JSON.stringify(turns)])
    if(blob.size>8192){
      const stream=blob.stream().pipeThrough(new CompressionStream("gzip"))
      const gzip=await new Response(stream).arrayBuffer()
      if(gzip.byteLength<blob.size)record={gzip}
    }
  }
  await setMany([["thread:"+id,record],["title:"+id,{id,title,updated:Date.now()}]],workspace())
}
