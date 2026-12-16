import React,{useEffect,useId,useLayoutEffect,useRef,useState} from "react"
import {createPortal} from "react-dom"
import {Check,ChevronDown,Search,Star} from "lucide-react"
import {priceFmt} from "./common.jsx"

// The leading edge gets a head start. Independent inset transitions also
// let a second tap interrupt the glide at the pill's current position.
export function Glide({as:Tag="div",className="",children,...props}){
  const ref=useRef()
  const activeKey=React.Children.toArray(children).find(c=>c.props?.["aria-pressed"])?.key
  useLayoutEffect(()=>{
    const root=ref.current,bar=root.firstElementChild
    function place(){
      const active=root.querySelector("button[aria-pressed=true]")
      bar.hidden=!active
      if(!active)return
      const x=active.offsetLeft,y=active.offsetTop
      if(bar.style.left!==x+"px")bar.dataset.dir=x<bar.offsetLeft?"left":"right"
      Object.assign(bar.style,{left:x+"px",right:(root.clientWidth-x-active.offsetWidth)+"px",top:y+"px",height:active.offsetHeight+"px"})
    }
    place()
    const active=root.querySelector("button[aria-pressed=true]")
    if(active&&root.scrollWidth>root.clientWidth){
      const right=active.offsetLeft+active.offsetWidth
      if(active.offsetLeft<root.scrollLeft)root.scrollLeft=Math.max(0,active.offsetLeft-6)
      else if(right>root.scrollLeft+root.clientWidth)root.scrollLeft=right-root.clientWidth+6
    }
    const observer=new ResizeObserver(place)
    observer.observe(root)
    for(const button of root.querySelectorAll("button"))observer.observe(button)
    return ()=>observer.disconnect()
  },[activeKey])
  return <Tag {...props} ref={ref} className={"glide "+className}><span aria-hidden="true" className="glidePill"/>{children}</Tag>
}

// Keep the shimmer moving over the incoming content until the reveal clears it.
export function Handoff({pending,kind="rows",className="",children}){
  const [cover,setCover]=useState(!!pending)
  useEffect(()=>{
    if(pending){setCover(true);return}
    if(cover){const id=setTimeout(()=>setCover(false),620);return ()=>clearTimeout(id)}
  },[pending,cover])
  return <div className={"handoff "+className+(cover&&!pending?" revealing":"")} aria-busy={!!pending}>
    {!pending&&children}
    {(cover||pending)&&<div aria-hidden="true" className={"skeleton sk-"+kind}>
      {Array.from({length:kind==="chart"?2:10},(_,i)=><div key={i}><span/><span/><span/></div>)}
    </div>}
  </div>
}

export function LiquidStar({active}){
  const ref=useRef(),previous=useRef(active)
  useLayoutEffect(()=>{
    if(active!==previous.current&&!matchMedia("(prefers-reduced-motion: reduce)").matches)
      ref.current.animate?.([{transform:"scale(1)"},{transform:"scale(.76) rotate(-12deg)"},{transform:"scale(1.38) rotate(9deg)"},{transform:"scale(1)"}],{duration:440,easing:"ease-out"})
    previous.current=active
  },[active])
  return <span ref={ref} className={"liquidStar"+(active?" filled":"")} aria-hidden="true"><Star/><Star fill="currentColor"/></span>
}

export function Price({value,format=priceFmt,as:Tag="code"}){
  const ref=useRef(),last=useRef(value)
  const display=format(value)
  useLayoutEffect(()=>{
    const before=last.current
    last.current=value
    if(before==null||value==null||format(before)===display)return
    const node=ref.current
    node.dataset.move=value>before?"up":"down"
    const timer=setTimeout(()=>delete node.dataset.move,1000)
    return ()=>{clearTimeout(timer);delete node.dataset.move}
  },[display])
  return <Tag className="tickPrice" ref={ref}>{display}</Tag>
}

export function SearchField({label,fieldRef,value,onChange,placeholder,global=false,onClear}){
  const local=useRef(),ref=fieldRef||local
  function clear(){onChange("");onClear?.();ref.current.blur()}
  return <div className={"unroll"+(global?" globalSearch":"")+(value?" populated":"")}>
    <button type="button" title={label} aria-label={"Open "+label} onClick={()=>ref.current.focus()}><Search/>{global&&<span>Search</span>}</button>
    <input ref={ref} aria-label={label} maxLength={64} value={value} onChange={e=>onChange(e.target.value)}
      onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();clear()}}} placeholder={placeholder}/>
    {global&&<kbd>Ctrl K</kbd>}
  </div>
}

// Position outside clipping panels. Flip above the trigger near the bottom edge.
export function GlassMenu({anchor,close,children,className="",...props}){
  const ref=useRef(),dismiss=useRef(close)
  dismiss.current=close
  useLayoutEffect(()=>{
    const el=ref.current,button=anchor.current
    if(!button)return
    function position(){
      const r=button.getBoundingClientRect(),gap=7
      const below=innerHeight-r.bottom-16,above=r.top-16
      const up=below<Math.min(el.scrollHeight,340)&&above>below
      const left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,r.right-el.offsetWidth))
      Object.assign(el.style,{left:left+"px",maxHeight:Math.max(70,Math.min(360,up?above:below))+"px",
        top:up?"auto":r.bottom+gap+"px",bottom:up?innerHeight-r.top+gap+"px":"auto",
        transformOrigin:Math.min(el.offsetWidth,Math.max(0,r.left+r.width/2-left))+"px "+(up?"bottom":"top")})
    }
    function outside(e){if(!el.contains(e.target)&&!button.contains(e.target))dismiss.current()}
    function key(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();dismiss.current();button.focus()}}
    position()
    const observer=new ResizeObserver(position)
    observer.observe(button);observer.observe(el)
    window.addEventListener("scroll",position,true)
    window.addEventListener("resize",position)
    document.addEventListener("pointerdown",outside,true)
    document.addEventListener("focusin",outside,true)
    document.addEventListener("keydown",key,true)
    return ()=>{
      observer.disconnect()
      window.removeEventListener("scroll",position,true)
      window.removeEventListener("resize",position)
      document.removeEventListener("pointerdown",outside,true)
      document.removeEventListener("focusin",outside,true)
      document.removeEventListener("keydown",key,true)
    }
  },[anchor])
  function slide(e){
    const item=e.target.closest("button,label")
    if(!className||!item||item.disabled||item.closest(".row"))return
    const bubble=e.currentTarget.firstElementChild
    Object.assign(bubble.style,{opacity:1,transform:"translate("+item.offsetLeft+"px,"+item.offsetTop+"px)",width:item.offsetWidth+"px",height:item.offsetHeight+"px"})
  }
  return createPortal(<div ref={ref} {...props} className={"glassMenu "+className}
    onFocus={slide} onPointerMove={slide} onPointerLeave={e=>{if(className)e.currentTarget.firstElementChild.style.opacity=0}}>
    {className&&<span aria-hidden="true" className="bubble"/>}{children}</div>,document.body)
}

export function GlassSelect({value,onChange,children,"aria-label":label}){
  const options=React.Children.toArray(children).map(({props:p})=>({value:p.value??p.children,text:p.children}))
  const index=Math.max(0,options.findIndex(o=>o.value===value))
  const [hot,hover]=useState(null),anchor=useRef(),list=useRef(),id=useId(),typed=useRef("")
  const open=hot!==null&&options.length>0
  function close(){hover(null);typed.current=""}
  function choose(i){
    if(!options[i])return
    onChange({target:{value:options[i].value}})
    close();anchor.current.focus()
  }
  useLayoutEffect(()=>{
    if(!open)return
    const item=list.current?.children[hot+1]
    if(item){
      item.focus({preventScroll:true})
      item.scrollIntoView({block:"nearest"})
    }
  },[open,hot])
  function keys(e){
    const n=options.length
    if(e.key==="Tab"){close();return}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      e.preventDefault()
      hover(open?(hot+(e.key==="ArrowDown"?1:n-1))%n:index)
    }else if(e.key==="Home"||e.key==="End"){
      e.preventDefault();hover(e.key==="Home"?0:n-1)
    }else if(e.key.length===1&&e.key!==" "&&!e.ctrlKey&&!e.metaKey){
      const c=e.key.toLowerCase(),query=typed.current+c
      const find=s=>options.findIndex(o=>String(o.text).toLowerCase().startsWith(s))
      typed.current=find(query)>=0?query:c
      if(find(typed.current)>=0)hover(find(typed.current))
    }
  }
  return <>
    <button ref={anchor} className="glassTrigger" aria-label={label} title={label} aria-expanded={open}
      aria-haspopup="listbox" aria-controls={open?id:undefined} disabled={!options.length}
      onKeyDown={keys} onClick={()=>open?close():hover(index)}><span>{options[index]?.text??"—"}</span><ChevronDown/></button>
    {open&&<GlassMenu anchor={anchor} close={close} onKeyDown={keys} role="listbox" aria-label={label} id={id}>
      <div ref={list} className="choices">
        <span aria-hidden="true" className="bubble" style={{transform:"translateY("+hot*100+"%)"}}/>
        {options.map((o,i)=><button key={o.value} tabIndex={i===hot?0:-1} role="option" aria-selected={index===i}
          onPointerMove={e=>{if(e.pointerType==="mouse"&&hot!==i)hover(i)}} onClick={()=>choose(i)}>
          {o.text}{index===i&&<Check/>}</button>)}
      </div>
    </GlassMenu>}
  </>
}
