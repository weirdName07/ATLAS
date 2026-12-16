// Read the network continuously. A single read can contain a fraction of a UTF-8
// character, many model deltas, or the entire reply including the verified turn.
export async function readChatStream(body,{signal,update,progress}){
  const reader=body.getReader(),decoder=new TextDecoder()
  let buffer="",target="",shown="",timer,finish

  function reset(){
    clearTimeout(timer)
    timer=undefined
    target=shown=""
    update("")
  }
  function paint(){
    timer=undefined
    if(shown===target){finish?.();return}
    const pending=target.slice(shown.length)
    // Keep small live deltas immediate and catch up faster after a large burst.
    const words=pending.match(/\S+\s*|\s+/gu)
    const count=Math.ceil(words.length/115)
    const piece=words.slice(0,count).join("")
    shown+=piece
    update(shown)
    const pause=/\n/u.test(piece)?210:/[.!?]["”)]?\s*$/u.test(piece)?165:/[,;:]\s*$/u.test(piece)?74:0
    const cadence=76+Math.min(54,piece.trim().length*6)
    timer=setTimeout(paint,cadence+pause)
  }
  function append(text){
    target+=text
    if(timer===undefined)paint()
  }
  function stop(){
    clearTimeout(timer)
    finish?.()
    reader.cancel().catch(()=>{})
  }
  signal.addEventListener("abort",stop,{once:true})
  try{
    for(;;){
      signal.throwIfAborted()
      const {value,done}=await reader.read()
      signal.throwIfAborted()
      buffer+=decoder.decode(value,{stream:!done})
      const lines=buffer.split("\n")
      buffer=done?"":lines.pop()
      for(const line of lines){
        // ATLAS sends one JSON data line per SSE event.
        if(!line.startsWith("data:"))continue
        const msg=JSON.parse(line.slice(5))
        if(msg.error)throw Error(msg.error)
        if(msg.reset)reset()
        if(msg.stage)progress(msg.stage)
        if(msg.delta)append(msg.delta)
        if(msg.turn){
          const answer=msg.turn.answer
          if(!answer.startsWith(target))reset()
          append(answer.slice(target.length))
          // Let React paint queued text before replacing the draft with citations.
          if(shown!==target)await new Promise(resolve=>{finish=resolve})
          signal.throwIfAborted()
          return msg.turn
        }
      }
      if(done)throw Error("Incomplete chat stream")
    }
  }finally{
    clearTimeout(timer)
    signal.removeEventListener("abort",stop)
    reader.cancel().catch(()=>{})
  }
}
