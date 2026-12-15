// Hosted tabs contact this machine directly. No private requests go to Vercel.
export const hosted=typeof location!=="undefined"&&!["127.0.0.1","localhost","[::1]"].includes(location.hostname)
const local="http://127.0.0.1:8765",key="atlas.pc"
const personal=/^(?:notes|chats|chat|disconnect|ticks)(?:\/|$|\?)/
export function paired(){
  try{return !!sessionStorage.getItem(key)}catch{return false}
}
export function request(path,opts={}){
  if(hosted&&(personal.test(path)||(path==="status"&&paired()))){
    const token=sessionStorage.getItem(key)
    if(!token)throw Error("Connect this PC first")
    return privateRequest(path,token,opts)
  }
  return fetch("/api/"+path,opts)
}
function privateRequest(path,token,opts={}){
  const headers=new Headers(opts.headers)
  headers.set("Authorization","Bearer "+token)
  return fetch(local+"/api/"+path,{...opts,headers,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")
export async function challenge(){
  const token=hex(crypto.getRandomValues(new Uint8Array(32)))
  const digest=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))))
  return {token,url:local+"/connect#"+new URLSearchParams({origin:location.origin,digest})}
}
export async function pair(token){
  const res=await privateRequest("status",token,{signal:AbortSignal.timeout(12000)})
  if(!res.ok||!(await res.json()).model)throw Error("Pairing failed")
  sessionStorage.setItem(key,token)
}
export async function disconnect(){
  try{await request("disconnect",{method:"POST",signal:AbortSignal.timeout(4000)})}
  finally{sessionStorage.removeItem(key)}
}
