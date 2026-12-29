self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
// Authenticated records must never enter the HTTP cache.
self.addEventListener('fetch',event=>{
  if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>new Response('Offline. Reconnect to sign in. Keep open registers in their existing tab.',{headers:{'Content-Type':'text/plain'}})))
})
