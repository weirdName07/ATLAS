// PricingData, shared wire format with ticks.py. Read just the fields used on
// the desk and skip unknown fields, including strings and fixed-width values.
export function readQuote(raw){
  const packet=JSON.parse(raw)
  if(packet.type!=="pricing")return
  const bytes=Uint8Array.from(atob(packet.message),s=>s.charCodeAt(0))
  const view=new DataView(bytes.buffer)
  let pos=0,symbol,price,millis,change=0
  function integer(){
    let value=0
    for(let i=0;i<10;i++){
      const b=view.getUint8(pos++)
      value+=(b&127)*128**i
      if(b<128)return value
    }
    throw Error("Invalid quote field")
  }
  while(pos<bytes.length){
    const tag=integer()
    if(tag===10){
      const length=integer()
      symbol=new TextDecoder().decode(bytes.subarray(pos,pos+length))
      pos+=length
    }else if(tag===21){price=view.getFloat32(pos,true);pos+=4}
    else if(tag===24){const n=integer();millis=n%2?-(n+1)/2:n/2}
    else if(tag===69){change=view.getFloat32(pos,true);pos+=4}
    else switch(tag&7){
      case 0:integer();break
      case 1:pos+=8;break
      case 2:{const n=integer();pos+=n;break}
      case 5:pos+=4;break
      default:return
    }
  }
  if(pos!==bytes.length||!symbol||!(millis>0)||!Number.isFinite(price)||!Number.isFinite(change))return
  return {symbol,price:+price.toFixed(Math.abs(price)<10?7:5),timestamp:Math.floor(millis/1000),millis,change:+change.toFixed(2)}
}

export function subscribeQuotes(symbols,receive,state){
  const wanted=new Set(symbols.split(","))
  let socket,retry,watchdog,backoff=1500,stopped=false
  function connect(){
    if(stopped||document.hidden)return
    state("connecting")
    function reconnect(){
      if(stopped||document.hidden)return
      clearTimeout(watchdog)
      state("fallback")
      retry=setTimeout(connect,backoff)
      backoff=Math.min(60000,backoff*2)
    }
    try{socket=new WebSocket("wss://streamer.finance.yahoo.com/?version=2")}
    catch{reconnect();return}
    const ws=socket
    function arm(){
      clearTimeout(watchdog)
      watchdog=setTimeout(()=>ws.close(),65000)
    }
    arm()
    ws.onopen=()=>{
      ws.send(JSON.stringify({subscribe:[...wanted]}))
      state("subscribed")
    }
    ws.onmessage=e=>{
      arm()
      let tick
      try{tick=readQuote(e.data)}catch{return}
      if(tick&&wanted.has(tick.symbol)){backoff=1500;receive(tick)}
    }
    ws.onclose=reconnect
  }
  function disconnect(){
    clearTimeout(retry);clearTimeout(watchdog)
    if(socket){
      socket.onopen=socket.onmessage=socket.onclose=null
      socket.close()
      socket=null
    }
  }
  function visibility(){disconnect();connect()}
  document.addEventListener("visibilitychange",visibility)
  connect()
  return ()=>{stopped=true;disconnect();document.removeEventListener("visibilitychange",visibility)}
}

export const tickTime=t=>t?.millis??(t?.timestamp??0)*1000

export function mergeQuote(row,tick,period="1d"){
  if(!row||!tick||tick.symbol!==row.symbol||tick.timestamp<row.timestamp)return row
  const points=row.points||[],base=points[0]?.[1]
  const change=period==="1d"?tick.change:base?(tick.price/base-1)*100:null
  const last=points.at(-1)
  const next=last?.[0]===tick.timestamp?points.slice(0,-1):points
  return {...row,...tick,change,stale:false,points:[...next,[tick.timestamp,tick.price]]}
}
