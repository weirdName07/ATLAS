import {createServer} from "vite"
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import assert from "node:assert/strict"

const server = await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true}})
try {
  const {App} = await server.ssrLoadModule("/src.jsx")
  const {default:Research} = await server.ssrLoadModule("/Research.jsx")
  const response = await fetch("http://127.0.0.1:8765/api/companies")
  assert.ok(response.ok)
  const data = await response.json()
  const html = renderToStaticMarkup(React.createElement(App,{data,initialNotes:{}}))
  for (const name of ["Microsoft","Apple","Alphabet","Peer comparison"]) assert.ok(html.includes(name))
  assert.equal(html.match(/aria-label="[A-Z]+ FY/g)?.length,15)
  assert.ok(!html.includes("NaN"))
  const research = renderToStaticMarkup(React.createElement(Research,{data}))
  for (const control of ["Ask ATLAS","Search passages","Add to library","Sources"]) {
    assert.ok(research.includes(control))
  }
  console.log("Research workspace rendered its question, search and upload controls.")
  console.log("Dashboard rendered all three companies and 15 chart points.")
} finally {
  await server.close()
}
