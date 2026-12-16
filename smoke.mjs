import {align,sma,ema,rsi,macd,relative,clusterEvents} from "./study.mjs"
import {build} from "esbuild"
import {createRequire} from "node:module"
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import assert from "node:assert/strict"
import {readChatStream} from "./chatStream.mjs"
import {mergeQuote,readQuote,tickTime,subscribeQuotes} from "./quotes.mjs"
{
  const raw=JSON.stringify({type:"pricing",message:"CghFVVJVU0Q9WBWVYIk/GIC5/Z3PaCoDQ0NZMA44AUUN7ri9ZQBIfrrYAQj1AgBIfrr9Ag3uuL0="})
  const tick=readQuote(raw)
  assert.equal(tick.symbol,"EURUSD=X")
  assert.equal(tick.timestamp,1797341032)
  assert.equal(tick.change,-.09)
  assert.equal(readQuote('{"type":"heartbeat"}'),undefined)
  const row={symbol:tick.symbol,price:1,timestamp:tick.timestamp-1,points:[[tick.timestamp-1,1]],stale:true}
  const current=mergeQuote(row,tick)
  assert.equal(current.stale,false)
  assert.equal(current.points.length,2)
  assert.equal(mergeQuote(current,{...tick,price:1.1}).points.length,2)
  assert.equal(mergeQuote(row,{...tick,timestamp:1}),row)
  assert.equal(mergeQuote(row,{...tick,symbol:"XYZ"}),row)
  assert.ok(tickTime(tick)>tickTime(row))
  assert.ok(Math.abs(mergeQuote(row,tick,"10y").change-7.32599)<.0001)
  const previous=globalThis.WebSocket
  let socket,closed=0,received=[]
  globalThis.document=new EventTarget()
  globalThis.WebSocket=class {
    constructor(){socket=this}
    send(payload){assert.deepEqual(JSON.parse(payload).subscribe,[tick.symbol])}
    close(){closed++}
  }
  try{
    const stop=subscribeQuotes(tick.symbol,t=>received.push(t),()=>{})
    socket.onopen()
    socket.onmessage({data:"bad packet"})
    socket.onmessage({data:raw})
    assert.deepEqual(received,[tick])
    document.hidden=true
    document.dispatchEvent(new Event("visibilitychange"))
    assert.equal(closed,1)
    document.hidden=false
    document.dispatchEvent(new Event("visibilitychange"))
    stop()
    assert.equal(closed,2)
  }finally{globalThis.WebSocket=previous;delete globalThis.document}
  console.log("Quote decoding, subscription lifecycle, ordering and period checks passed.")
}
{
  const encode=s=>new TextEncoder().encode(s)
  const event=msg=>"data: "+JSON.stringify(msg)+"\r\n\r\n"
  const final=answer=>event({turn:{answer,refs:[]}})
  function stream(){
    let wire
    const body=new ReadableStream({start(c){wire=c}})
    const abort=new AbortController(),frames=[],stages=[]
    const result=readChatStream(body,{signal:abort.signal,update:s=>frames.push(s),progress:s=>stages.push(s)})
    return {wire,abort,frames,stages,result}
  }
  const burst=stream()
  burst.wire.enqueue(encode(event({delta:"An entire "})+event({delta:"reply at once."})+final("An entire reply at once.")))
  burst.wire.close()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(burst.frames,["An "])
  assert.equal((await burst.result).answer,"An entire reply at once.")
  assert.ok(burst.frames.length>2)
  assert.equal(burst.frames.at(-1),"An entire reply at once.")

  const live=stream()
  const first=encode(event({stage:"Reading"})+event({delta:"₹42 "}))
  for(const byte of first)live.wire.enqueue(Uint8Array.of(byte))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(live.frames,["₹42 "])
  assert.deepEqual(live.stages,["Reading"])
  live.wire.enqueue(encode(event({delta:"discard this draft"})+event({reset:true})+final("Verified answer.")))
  assert.equal((await live.result).answer,"Verified answer.")
  assert.equal(live.frames.at(-1),"Verified answer.")
  assert.ok(!live.frames.some(s=>s.includes("discard")))

  const stopped=stream()
  stopped.wire.enqueue(encode(final("This queued reply must stop promptly.")))
  await new Promise(resolve=>setImmediate(resolve))
  stopped.abort.abort()
  await assert.rejects(stopped.result,{name:"AbortError"})
  const broken=stream()
  broken.wire.close()
  await assert.rejects(broken.result,/Incomplete/)
  console.log("Live, batched, reset, cancelled and incomplete chat stream checks passed.")
}
{
  const bundle=await build({stdin:{contents:'export * from "./src.jsx"; export {default as Chart} from "./Chart.jsx"; export {rankStory} from "./News.jsx"; export {isCompany} from "./IssuerPicker.jsx"; export {Citations} from "./Conversation.jsx"; export {Positions} from "./Markets.jsx"',resolveDir:process.cwd()},platform:"node",format:"cjs",bundle:true,write:false,
    loader:{".css":"empty"},external:["react","react-dom","lucide-react"]})
  const mod={exports:{}}
  new Function("require","module",bundle.outputFiles[0].text)(createRequire(import.meta.url),mod)
  const {App,Citations,Positions,Chart,rankStory}=mod.exports
  for(const t of ["TCS.NS","NVDA","7203.T","0700.HK","BRK-B"])assert.ok(mod.exports.isCompany(t))
  for(const t of ["^GSPC","GC=F","BTC-USD"])assert.ok(!mod.exports.isCompany(t))
  assert.ok(!mod.exports.isCompany("SPY","ETF"))
  const html=renderToStaticMarkup(React.createElement(App))
  assert.match(html,/aria-label="Issuer"/)
  assert.match(html,/>Companies</)
  for(const marker of ["glidePill","glassTrigger","sk-tape","sk-market","sk-news","sk-table","sk-chart","liquidStar","globalSearch"]){
    assert.ok(html.includes(marker),marker)
  }
  assert.ok(!html.includes("<select"))
  for(const name of ["Global markets","Price chart","Financials","News wire","Research Notes","SEC Filings","Earnings Calls","Analyst Reports","Saved Documents","Candles","Compare","Studies","Draw","3M","5Y","MAX","Watchlists","Portfolio","Collapse assistant","Expand Atlas","History","New"]){
    assert.ok(html.includes(name),name)
  }
  assert.ok(!html.includes('type="file"'))
  assert.match(html,/>10Y</)
  const citation=renderToStaticMarkup(React.createElement(Citations,{refs:[{name:"Quote",chart:{symbol:"GC=F",points:[[1,100],[2,105]],change:5}}]}))
  assert.match(citation,/Show GC=F findings on chart/)
  assert.match(citation,/spark up/)
  assert.deepEqual(sma([1,2,3,4],3),[null,null,2,3])
  assert.deepEqual(ema([1,2,3,4],3),[null,null,2,3])
  const prices=Array.from({length:40},(_,i)=>i)
  assert.equal(rsi(prices)[14],100)
  assert.equal(rsi(prices.slice().reverse())[14],0)
  assert.equal(rsi(prices.map(()=>2))[14],50)
  assert.equal(macd(prices).signal[32],null)
  assert.equal(macd(prices).signal[33],7)
  assert.deepEqual(align([[0],[1],[2],[3]],relative([[1,4],[3,5]])),[null,0,0,25])
  assert.deepEqual(clusterEvents([{time:50},{time:1},{time:12}],x=>x).map(g=>g.items.length),[2,1])
  const stock={symbol:"MSFT",kind:"EQUITY",price:104,currency:"USD",points:[[1,100],[2,105],[3,104]],candles:[[1,98,102,97,100,40],[2,100,107,98,105,80]],annotations:[{time:1,label:"Dividend"}]}
  const chart=renderToStaticMarkup(React.createElement(Chart,{stock,period:"max",symbol:"MSFT"}))
  assert.match(chart,/Last bar/)
  assert.match(chart,/Dividend/)
  assert.match(chart,/<rect/)
  assert.doesNotMatch(chart,/NaN|Infinity/)
  assert.match(renderToStaticMarkup(React.createElement(Chart,{stock,period:"17y",symbol:"MSFT"})),/aria-pressed="true">17Y/)
  assert.equal(rankStory({title:"Gold jumps"},"GC=F").tag,"GC=F")
  assert.equal(rankStory({title:"Central bank reviews inflation"},"GC=F").tag,"Macro")
  globalThis.localStorage={getItem:()=>JSON.stringify({MSFT:"2",SAP:"3"})}
  const portfolio=renderToStaticMarkup(React.createElement(Positions,{watch:["MSFT","SAP"],prices:{MSFT:stock,SAP:{...stock,currency:"EUR"}}}))
  delete globalThis.localStorage
  assert.match(portfolio,/208.00 USD/)
  assert.match(portfolio,/312.00 EUR/)
  console.log("Dashboard, citation controls and chart indicator checks passed.")
}
{
  await import("fake-indexeddb/auto")
  globalThis.location=new URL("https://atlas-example.vercel.app/")
  const {hosted,hostedQuestion,browserRecord,saveThread,retryQuestion,retryable}=await import("./connection.mjs")
  assert.equal(hosted,true)
  const turns=Array.from({length:6},(_,i)=>({question:"Question "+i,answer:"a".repeat(900),symbol:"AAPL",refs:[{chart:{points:[[1,10]]}}]}))
  await saveThread("first",turns,false)
  await saveThread("edited",turns.slice(0,2),true)
  assert.equal((await browserRecord("chats")).length,2)
  assert.equal((await browserRecord("chats/first")).length,6)
  assert.equal((await browserRecord("chats/edited")).length,2)
  turns.at(-1).refs[0].chart.period="17y"
  const next=hostedQuestion("What changed?","MSFT","3mo",null,turns)
  assert.equal(next.history.at(-1).period,"17y")
  const failed=[
    {...turns[0],route:"Chart analysis",refs:[{chart:{period:"10y"}}]},
    {...turns[1],route:"AI access denied · Ars Technica",story:{id:"a".repeat(64)}},
    {...turns[2],route:"No coverage"}
  ]
  assert.ok(failed.every(retryable))
  assert.equal(retryQuestion(failed,0,"1d").period,"10y")
  const retry=retryQuestion(failed,1,"1d")
  assert.equal(retry.story,failed[1].story.id)
  assert.equal(retry.symbol,"AAPL")
  assert.equal(retry.history.length,1)
  assert.equal(retry.history[0].answer,"")
  assert.equal(failed[0].answer.length,900)
  assert.equal(next.history.length,4)
  assert.equal(next.history[0].question,"Question 2")
  assert.equal(next.history[0].answer.length,600)
  assert.ok(!JSON.stringify(next).includes("chart"))
  await browserRecord("notes/GC%3DF",{method:"PUT",body:JSON.stringify({body:"#saved"})})
  assert.deepEqual(await browserRecord("notes"),{"GC=F":"#saved"})
  const large=[{...turns[0],answer:"Research 🔎".repeat(2000)}]
  await saveThread("large",large,false)
  assert.deepEqual(await browserRecord("chats/large"),large)
  await browserRecord("chats/large",{method:"DELETE"})
  assert.deepEqual(await browserRecord("chats/large"),[])
  assert.deepEqual((await browserRecord("chats")).map(c=>c.id).sort(),["edited","first"])
  assert.deepEqual(await browserRecord("notes"),{"GC=F":"#saved"})
  delete globalThis.location
  console.log("Browser history, revisions, notes and bounded context checks passed.")
}
