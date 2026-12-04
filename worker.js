const base = self.registration.scope;
const sessions = new Map();
const mime = { html:"text/html; charset=utf-8", js:"text/javascript", css:"text/css", json:"application/json", svg:"image/svg+xml", jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp", avif:"image/avif", woff2:"font/woff2", mp4:"video/mp4", webm:"video/webm", glb:"model/gltf-binary", xml:"application/xml", txt:"text/plain" };
self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
async function decrypt(name,key) {
  const response=await fetch(new URL("sealed/"+name,base),{cache:"no-store"});
  if(!response.ok)throw Error("A preview file is unavailable.");
  const data=new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({name:"AES-GCM",iv:data.subarray(0,12)},key,data.subarray(12));
}
async function readSessionKey(hex) {
  if(typeof hex!=="string" || !/^[a-f0-9]{64}$/.test(hex))throw Error("Missing session");
  const raw=Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16));
  return crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
}
self.addEventListener("message",event=>{
  if(event.data?.kind!=="bind" || !event.source?.url.startsWith(base))return;
  const {hex,files}=event.data;
  if(!files || !Object.values(files).every(id=>typeof id==="string" && /^[a-f0-9]{32}$/.test(id)))return;
  event.waitUntil(readSessionKey(hex).then(key=>sessions.set(event.source.id,{key,files})));
});
async function session(key) {
  const index=await decrypt("index",key);
  return {key, files:JSON.parse(new TextDecoder().decode(index))};
}
function lookup(files,name) {
  return [name,name+".html",name.replace(/\/?$/,"/")+"index.html"].find(id=>Object.hasOwn(files,id));
}
self.addEventListener("message",event=>{
  if(event.data?.kind!=="open" || !event.source?.url.startsWith(base))return;
  event.waitUntil((async()=>{
    const port=event.ports[0];
    try {
      const state=await session(event.data.key);
      const name=decodeURIComponent(event.data.path.slice(new URL(base).pathname.length))||"index.html";
      const page=lookup(state.files,name.replace(/\/$/,""))||"404.html";
      const data=await decrypt(state.files[page],state.key);
      sessions.set(event.source.id,state);
      port.postMessage({ok:true,html:new TextDecoder().decode(data)});
    } catch(e) {port.postMessage({ok:false,problem:e.name==="OperationError"?"Incorrect password. Try again.":"The preview could not be opened. Reload and try again."});}
  })());
});
async function restore(clientId) {
  if(sessions.has(clientId))return sessions.get(clientId);
  const client=await self.clients.get(clientId);
  if(!client || !client.url.startsWith(base))return null;
  const pair=new MessageChannel();
  const key=await new Promise(resolve=>{
    const timer=setTimeout(()=>{pair.port1.close();resolve(null)},3000);
    pair.port1.onmessage=e=>{clearTimeout(timer);pair.port1.close();resolve(e.data)};
    client.postMessage({kind:"resume"},[pair.port2]);
  });
  if(!key)return null;
  const state=await session(typeof key==="string" ? await readSessionKey(key) : key);sessions.set(clientId,state);return state;
}
async function resource(event,name) {
  const state=await restore(event.clientId);
  if(!state || !Object.hasOwn(state.files,name))return new Response(null,{status:404});
  const body=await decrypt(state.files[name],state.key);
  const headers={"Content-Type":mime[name.split(".").pop()]||"application/octet-stream","Cache-Control":"no-store","Accept-Ranges":"bytes"};
  const range=event.request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if(range && (range[1]||range[2])){
    const a=range[1]?Number(range[1]):Math.max(0,body.byteLength-Number(range[2]));
    const b=range[1]&&range[2]?Math.min(Number(range[2]),body.byteLength-1):body.byteLength-1;
    if(a>b)return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+body.byteLength}});
    return new Response(body.slice(a,b+1),{status:206,headers:{...headers,"Content-Range":"bytes "+a+"-"+b+"/"+body.byteLength}});
  }
  return new Response(body,{headers});
}
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET"||!req.url.startsWith(base))return;
  const name=decodeURIComponent(new URL(req.url).pathname.slice(new URL(base).pathname.length));
  if(req.mode==="navigate"){event.respondWith(fetch(new URL("index.html",base),{cache:"no-store"}));return;}
  if(["session.js","worker.js","robots.txt"].includes(name)||name.startsWith("sealed/"))return;
  event.respondWith(resource(event,name).catch(()=>new Response(null,{status:503})));
});
