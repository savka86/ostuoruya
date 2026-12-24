'use strict';
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {ensure,publicInfo}=require('./policy');
const {allowed}=require('../layout');
const dist=path.resolve(__dirname,'..','dist');
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',webp:'image/webp'};
const files=new Set(['index.html','offer.html','privacy.html','consent.html','legal.css','styles.css','books.js','layout.js','app.js','reader.js']);
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function decorate(input,cfg){
 if(!cfg?.publish)return input;
 return input.replace(/<div class="edition" id="notice">[^<]*<\/div>/,'<div class="edition" id="notice">Условия заказа · 24 декабря 2026 г.</div>')
 .replace(/<span data-field="(seller|contact|storage|providers|origin)">[^<]*<\/span>/g,(_,k)=>escape(cfg[k]))
 .replace('<div id="seller">Предпросмотр без приёма платежей</div>',()=>'<div id="seller">'+escape(cfg.seller)+'</div>')
}
async function body(req){
 ensure(/^application\/json(?:;|$)/i.test(req.headers['content-type']||''),415);
 const chunks=[];let total=0;
 for await(const part of req){total+=part.length;ensure(total<=24576,413);chunks.push(part)}
 let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{ensure(false)}
 ensure(data&&typeof data==='object'&&!Array.isArray(data));return data
}
function web({service,cfg={}}={}){
 return http.createServer({requestTimeout:30000,headersTimeout:12000},async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  function send(status,data,type='application/json; charset=utf-8'){
   res.writeHead(status,{'Content-Type':type});
   res.end(req.method==='HEAD'?undefined:Buffer.isBuffer(data)?data:JSON.stringify(data))
  }
  try{
   const route=req.url.split('?')[0];
   if(route==='/api/health'&&req.method==='GET'){
    return send(200,service?await service.health():publicInfo(false,null,false))
   }
   if(route.startsWith('/api/')){
    ensure(service,410,'Оформление на витрине закрыто.');
    ensure(req.method==='POST',405);
    if(route==='/api/webhook'){
     await service.webhook(await body(req));return send(200,{ok:true})
    }
    ensure(req.headers.origin===cfg.origin&&req.headers['x-ost']==='5',403,'Откройте заказ на сайте.');
    const data=await body(req);
    if(route==='/api/challenge')return send(200,await service.challenge(data,req.headers['x-real-ip']||req.socket.remoteAddress));
    if(route==='/api/orders')return send(200,await service.start(data,req.headers['x-real-ip']||req.socket.remoteAddress));
    if(route==='/api/status')return send(200,service.status(data));
    if(route==='/api/download'){
     const pdf=service.download(data);
     res.setHeader('Content-Disposition','attachment; filename="ostuoruya.pdf"');
     return send(200,pdf,'application/pdf')
    }
    return send(404,{error:'Страница недоступна.'})
   }
   ensure(['GET','HEAD'].includes(req.method),405);
   const name=route==='/'?'index.html':route.slice(1);
   const art=/^art\/(?:hero[01235]|([0124])\d)\.webp$/.exec(name);
   ensure(files.has(name)||art&&(!art[1]||allowed(+art[1])),404,'Страница не найдена.');
   let file=await fs.readFile(path.join(dist,name));
   const ext=name.split('.').at(-1);
   if(ext==='html')file=Buffer.from(decorate(file.toString('utf8'),cfg));
   if(ext==='webp')res.setHeader('Cache-Control','public, max-age=86400');
   send(200,file,mime[ext])
  }catch(e){
   if(res.headersSent)return res.end();
   const known=Number.isInteger(e.http);
   send(known?e.http:e.code==='ENOENT'?404:503,{error:known?e.message:'Сервис временно недоступен. Проверьте заказ позже.'})
  }
 })
}
module.exports={web,decorate};
