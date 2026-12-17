// Same-origin static site, authenticated gateway and event stream.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
const allowed = new Set(['/index.html','/admin.html','/styles.css','/desktop.css','/chat-experience.js','/chat-experience.css','/shared.js','/integration-config.js','/sync.js','/client.js','/admin.js','/admin-assistant.js','/admin-account.js','/gateway-client.js','/voice.js','/pwa.js','/pwa.css','/service-worker.js','/manifest.webmanifest','/notification-center.js','/booking-celebration.js','/booking-celebration.css']);
for(const asset of ['/admin-catalog.js','/admin-brand.js','/admin-workspace.css'])allowed.add(asset);
function createServer({root=__dirname,gateway=require('./integration/gateway.cjs').createGateway({root})}={}){
return http.createServer((req,res)=>{
  let route;
  try { route=decodeURIComponent(new URL(req.url,'http://localhost').pathname); } catch {res.writeHead(400);return res.end('Bad request');}
  if(route.startsWith('/api/')||route.startsWith('/internal/')||route==='/webhooks/whatsapp'){gateway.handle(req,res,new URL(req.url,'http://localhost')).catch(()=>{if(!res.headersSent){res.writeHead(500);res.end('Gateway error');}});return;}
  if(req.method!=='GET' && req.method!=='HEAD'){res.writeHead(405);return res.end('Method not allowed');}
  if(route==='/') route='/index.html';
  if(!allowed.has(route) && !/^\/assets\/[a-zA-Z0-9._-]+$/.test(route)){res.writeHead(404);return res.end('Not found');}
  const file=path.resolve(root,'.'+route);
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end('Forbidden');}
  fs.stat(file,(err,stat)=>{
    if(err||!stat.isFile()){res.writeHead(404);return res.end('Not found');}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD') return res.end();
    const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
  });
});
}
if(require.main===module){const port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1';createServer().listen(port,host,()=>console.log(`Turismo Tropical: http://${host}:${port}`));}
module.exports={createServer};
