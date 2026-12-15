export function sma(v,n){
  let sum=0
  return v.map((x,i)=>{sum+=x-(v[i-n]??0);return i<n-1?null:sum/n})
}
export function ema(v,n){
  let avg
  return v.map((x,i)=>{
    if(i<n-1)return null
    avg=i===n-1?v.slice(0,n).reduce((a,b)=>a+b,0)/n:avg+(x-avg)*2/(n+1)
    return avg
  })
}
export function rsi(v,n=14){
  let up=0,down=0
  return v.map((x,i)=>{
    if(!i)return null
    const d=x-v[i-1]
    up=up*(i<=n?1:(n-1)/n)+Math.max(0,d)/n
    down=down*(i<=n?1:(n-1)/n)+Math.max(0,-d)/n
    return i<n?null:up+down===0?50:100*up/(up+down)
  })
}
export function macd(v){
  const fast=ema(v,12),slow=ema(v,26)
  const line=slow.map((s,i)=>s==null?null:fast[i]-s)
  const signal=Array(25).fill(null).concat(ema(line.slice(25),9)).slice(0,v.length)
  return {line,signal}
}
export function relative(points){
  const first=points[0]?.[1]
  return first?points.map(([t,v])=>[t,100*(v/first-1)]):[]
}
export function align(timeline,other){
  let j=-1
  return timeline.map(([time])=>{
    while(other[j+1]&&other[j+1][0]<=time)j++
    return other[j]?.[1]??null
  })
}

// Combine dense corporate events without shifting the underlying price samples.
export function clusterEvents(events,x){
  const groups=[]
  for(const event of [...events].sort((a,b)=>a.time-b.time)){
    const center=x(event.time),last=groups.at(-1)
    if(!last||center-last.center>=32)groups.push({center,items:[event]})
    else last.items.push(event)
  }
  return groups
}
