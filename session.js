// A sleeping worker can ask the open tab for its session key again.
(() => {
  const slot = document.currentScript.dataset.slot;
  navigator.serviceWorker.addEventListener("message", async event => {
    if (event.source !== navigator.serviceWorker.controller || event.data?.kind !== "resume") return;
    const hex = sessionStorage.getItem(slot);
    const key = hex ? await crypto.subtle.importKey("raw", Uint8Array.from(hex.match(/../g),v=>parseInt(v,16)), "AES-GCM", false, ["decrypt"]) : null;
    event.ports[0].postMessage(key);
  });
})();
