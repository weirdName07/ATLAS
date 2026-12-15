import React,{useEffect,useState} from "react"
import {Drawer} from "./common.jsx"
import {challenge,pair,disconnect,paired} from "./connection.mjs"

export default function Connect({close,onChange}){
  const [code,set]=useState(null),[busy,wait]=useState(false),[error,fail]=useState("")
  useEffect(()=>{challenge().then(set).catch(()=>fail("Open this site over HTTPS to connect."))},[])
  async function finish(){
    wait(true)
    try{await pair(code.token);onChange(true);close()}
    catch{fail("Couldn’t reach the approved PC. Check that ATLAS is running, approve this tab and allow local network access in your browser.")}
    finally{wait(false)}
  }
  async function forget(){
    wait(true)
    try{await disconnect()}catch{/* The local server may already be offline. */}
    onChange(false);close()
  }
  return <Drawer title="Private PC connection" close={close}>
    <p>Market data and news load publicly. Chat, history and research notes use your own ATLAS server directly. Only connect a deployment you trust.</p>
    {paired()&&<button disabled={busy} onClick={forget}>Disconnect this tab</button>}
    <h3>{paired()?"Reconnect":"Connect"} Qwen</h3>
    <p>1. On this PC, start Ollama and run <code>start.cmd</code> in ATLAS.</p>
    <p>2. Open the local approval page. Check that the site matches <b>{location.origin}</b> and choose Allow this tab.</p>
    {code&&<a href={code.url} target="_blank" rel="noopener noreferrer">Open local approval page ↗</a>}
    <p>3. Come back here and finish connecting. Allow local network access if your browser asks.</p>
    <button className="accent" disabled={!code||busy} onClick={finish}>{busy?"Connecting…":"Finish connecting"}</button>
    {error&&<p role="alert">{error}</p>}
    <small>This connection works on the PC running ATLAS. Pair again after a server restart or after 12 hours.</small>
  </Drawer>
}
