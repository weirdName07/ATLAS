import {align,sma,ema,rsi,macd,relative,clusterEvents} from "./study.mjs"
import {build} from "esbuild"
import {createRequire} from "node:module"
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import assert from "node:assert/strict"
{
  const bundle=await build({entryPoints:["src.jsx"],platform:"node",format:"cjs",bundle:true,write:false,
    loader:{".css":"empty"},external:["react","react-dom","lucide-react"]})
  const mod={exports:{}}
  new Function("require","module",bundle.outputFiles[0].text)(createRequire(import.meta.url),mod)
  const {App,Citations}=mod.exports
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
  console.log("Dashboard, citation controls and chart indicator checks passed.")
}
