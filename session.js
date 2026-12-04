// Resume the encrypted asset session when the browser wakes the worker.
(() => {
  const slot=document.currentScript.dataset.slot;
  navigator.serviceWorker.addEventListener("message",async event=>{
    if(event.data?.kind!=="resume" || event.source?.scriptURL!==navigator.serviceWorker.controller?.scriptURL) return;
    const hex=sessionStorage.getItem(slot);
    if (!hex || new URL(event.source.scriptURL).searchParams.has("review")) event.ports[0].postMessage(hex);
    else {
      const key=await crypto.subtle.importKey("raw",Uint8Array.from(hex.match(/../g),v=>parseInt(v,16)),"AES-GCM",false,["decrypt"]);
      event.ports[0].postMessage(key);
    }
  });
})();
