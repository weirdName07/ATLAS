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
  const {App}=mod.exports
  const html=renderToStaticMarkup(React.createElement(App))
  for(const name of ["Global markets","Price chart","Financials","World news","Notes","SEC filings","Atlas assistant","History","New"]){
    assert.ok(html.includes(name),name)
  }
  assert.ok(!html.includes('type="file"'))
  console.log("All seven panels rendered without upload controls.")
}
