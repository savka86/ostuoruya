'use strict';
const {hash,key}=require('./auth');
const config=require('./db');
const fail=(code,message)=>{throw Object.assign(new Error(message),{http:code})};
const check=(condition,message='Проверьте данные запроса.',code=400)=>{if(!condition)fail(code,message)};
const uuid=v=>typeof v==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const media=v=>typeof v==='string' && /^[a-zA-Z0-9_-]{3,160}$/.test(v);
async function db(auth,path,method='GET',body){
 let r;
 try{
  r=await fetch(config.url+path,{method,headers:{apikey:config.key,...auth,'Content-Type':'application/json',Prefer:'return=representation'},
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(6000),redirect:'error',cache:'no-store'});
  if(r.ok)return r.status===204?[]:await r.json()
 }catch{fail(503,'Нет связи с журналом заказов. Обновите список перед продолжением.')}
 if(r.status===409)fail(409,'Запись уже есть. Откройте её в журнале.');
 if([401,403].includes(r.status))fail(403,'Доступ к записи закрыт. Проверьте доступ сервера к заказам.');
 fail(503,'Журнал временно недоступен. Проверьте заказ перед продолжением.')
}
function secure(res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
}
function api(handler){
 return async function(req,res){
  secure(res);
  try{
   check(req.method==='POST','Используйте POST.',405);
   check(/^application\/json(?:;|$)/i.test(req.headers['content-type']||'') && req.headers['x-ost']==='4','Откройте страницу на сайте.',403);
   check(!req.headers.origin||req.headers.origin==='https://'+req.headers.host,'Доступ с другого сайта закрыт.',403);
   const p=req.body;
   check(p&&typeof p==='object'&&!Array.isArray(p));
   await handler(req,res,p)
  }catch(e){
   if(res.headersSent){res.end();return}
   res.status(e.http||500).json({error:e.http?e.message:'Временная ошибка. Вернитесь в «Мои книги».'})
  }
 }
}
module.exports={hash,key,check,fail,uuid,media,db,api,secure};
