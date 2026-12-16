import React,{useEffect,useLayoutEffect,useRef,useState} from "react"
import {Minimize2,Maximize2} from "lucide-react"

export function AtlasMark({size=22}){
  return <img className="atlasMark" width={size} height={size} src="/atlas.svg" alt=""/>
}

export function Box({title,icon:Icon,tools,area,children,inactive=false}){
  const [big,expand]=useState(false)
  const panel=useRef(),start=useRef()
  function resize(next){
    start.current=panel.current.getBoundingClientRect()
    expand(next)
  }
  useEffect(()=>{
    if(!big)return
    const close=()=>resize(false)
    const key=e=>{if(e.key==="Escape"&&!e.defaultPrevented&&!document.querySelector("dialog[open]"))close()}
    window.addEventListener("keydown",key)
    window.addEventListener("atlas-chart",close)
    return ()=>{
      window.removeEventListener("keydown",key)
      window.removeEventListener("atlas-chart",close)
    }
  },[big])
  useLayoutEffect(()=>{
    const from=start.current,el=panel.current
    start.current=null
    if(!from||inactive||!el.animate||matchMedia("(prefers-reduced-motion: reduce)").matches)return
    // Measure the final layout once. On reversal start from the current rendered frame.
    const to=el.getBoundingClientRect()
    if(!to.width||!to.height)return
    const move="translate("+(from.left-to.left)+"px,"+(from.top-to.top)+"px)"
    const scale="scale("+from.width/to.width+","+from.height/to.height+")"
    const animation=el.animate([
      {transform:move+" "+scale,transformOrigin:"0 0",zIndex:26},
      {transform:"translate(0,0) scale(1)",transformOrigin:"0 0",zIndex:26}
    ],{duration:big?520:460,easing:"cubic-bezier(.2,.78,.18,1)"})
    return ()=>animation.cancel()
  },[big,inactive])
  return <>
    {big&&!inactive&&<div aria-hidden="true" className={"panelSpace space-"+area}/>}
    <section ref={panel} inert={inactive} tabIndex={-1} className={"box "+area+(big&&!inactive?" expanded":"")}>
      <div className="bar"><Icon size={18}/><h2>{title}</h2><div className="tools">{tools}</div>
        <button aria-label={(big?"Restore ":"Expand ")+title} onClick={()=>resize(!big)}>{big?<Minimize2/>:<Maximize2/>}</button>
      </div>{children}
    </section>
  </>
}
