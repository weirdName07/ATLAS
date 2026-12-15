import {align,sma,ema,rsi,macd,relative,clusterEvents} from "./study.mjs"
import {build} from "esbuild"
import {createRequire} from "node:module"
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import assert from "node:assert/strict"
{
  const bundle=await build({stdin:{contents:'export * from "./src.jsx"; export {default as Chart} from "./Chart.jsx"; export {rankStory} from "./Workspace.jsx"',resolveDir:process.cwd()},platform:"node",format:"cjs",bundle:true,write:false,
    loader:{".css":"empty"},external:["react","react-dom","lucide-react"]})
  const mod={exports:{}}
  new Function("require","module",bundle.outputFiles[0].text)(createRequire(import.meta.url),mod)
  const {App,Citations,Positions,Chart,rankStory}=mod.exports
  const html=renderToStaticMarkup(React.createElement(App))
  for(const name of ["Global markets","Price chart","Financials","News wire","Research Notes","SEC Filings","Earnings Calls","Analyst Reports","Saved Documents","Candles","Compare","Studies","Draw","3M","5Y","MAX","Watchlists","Portfolio","Collapse assistant","Atlas assistant","History","New"]){
    assert.ok(html.includes(name),name)
  }
  assert.ok(!html.includes('type="file"'))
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
  const {hosted,hostedQuestion,browserRecord,saveThread}=await import("./connection.mjs")
  assert.equal(hosted,true)
  const turns=Array.from({length:6},(_,i)=>({question:"Question "+i,answer:"a".repeat(900),symbol:"AAPL",refs:[{chart:{points:[[1,10]]}}]}))
  await saveThread("first",turns,false)
  await saveThread("edited",turns.slice(0,2),true)
  assert.equal((await browserRecord("chats")).length,2)
  assert.equal((await browserRecord("chats/first")).length,6)
  assert.equal((await browserRecord("chats/edited")).length,2)
  const next=hostedQuestion("What changed?","MSFT","3mo",null,turns)
  assert.equal(next.history.length,4)
  assert.equal(next.history[0].question,"Question 2")
  assert.equal(next.history[0].answer.length,600)
  assert.ok(!JSON.stringify(next).includes("chart"))
  await browserRecord("notes/GC%3DF",{method:"PUT",body:JSON.stringify({body:"#saved"})})
  assert.deepEqual(await browserRecord("notes"),{"GC=F":"#saved"})
  delete globalThis.location
  console.log("Browser history, revisions, notes and bounded context checks passed.")
}
