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
  const originalFetch=globalThis.fetch
  const storage=new Map(),calls=[]
  globalThis.location=new URL("https://atlas-example.vercel.app/")
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  globalThis.fetch=async(url,opts={})=>{
    calls.push({url,opts})
    return {ok:true,json:async()=>({model:"local"})}
  }
  try{
    const {request,challenge,pair,disconnect}=await import("./connection.mjs")
    assert.throws(()=>request("chat/stream"),/Connect/)
    assert.throws(()=>request("chats"),/Connect/)
    assert.throws(()=>request("notes/MSFT"),/Connect/)
    assert.equal(calls.length,0)
    const {token,url}=await challenge()
    assert.ok(!url.includes(token))
    assert.equal(new URL(url).origin,"http://127.0.0.1:8765")
    await pair(token)
    for(const endpoint of ["chat/stream","notes/MSFT","chats/1","ticks?symbols=AAPL","status"]){
      await request(endpoint)
      assert.equal(calls.at(-1).url,"http://127.0.0.1:8765/api/"+endpoint)
      assert.equal(calls.at(-1).opts.headers.get("Authorization"),"Bearer "+token)
      assert.equal(calls.at(-1).opts.redirect,"error")
    }
    await request("markets")
    assert.equal(calls.at(-1).url,"/api/markets")
    assert.equal(calls.at(-1).opts.headers,undefined)
    await disconnect()
    assert.throws(()=>request("chats"),/Connect/)
    console.log("Hosted request routing and private PC connection checks passed.")
  }finally{
    globalThis.fetch=originalFetch
    delete globalThis.location
    delete globalThis.sessionStorage
  }
}
