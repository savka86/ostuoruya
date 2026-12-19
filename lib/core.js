'use strict';
const {createHash,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const config=require('./db');
const hash=v=>createHash('sha256').update(v).digest('hex');
const key=()=>process.env.POLZA_API_KEY?.trim();
const fail=(code,message)=>{throw Object.assign(new Error(message),{http:code})};
const check=(condition,message='Проверьте данные запроса.',code=400)=>{if(!condition)fail(code,message)};
const uuid=v=>typeof v==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const media=v=>typeof v==='string' && /^[a-zA-Z0-9_-]{3,160}$/.test(v);
function receipt(v){
 check(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'Нет кода заказа на этом устройстве.',403);
 return {'x-book-receipt':v}
}
function cipherKey(){return Buffer.from(hash('ostuoruya-session-v3:'+key()),'hex')}
function ticket(proof){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',cipherKey(),iv);
 const data=Buffer.concat([c.update(JSON.stringify([proof,Date.now()+28800000])),c.final()]);
 return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64url')
}
function session(req){
 if(!key())return null;
 try{
  const raw=Buffer.from(req.headers.cookie.match(/(?:^|;\s*)__Host-ost=([\w-]{30,350})(?:;|$)/)[1],'base64url');
  const d=createDecipheriv('aes-256-gcm',cipherKey(),raw.subarray(0,12));
  d.setAuthTag(raw.subarray(12,28));
  const [proof,exp]=JSON.parse(Buffer.concat([d.update(raw.subarray(28)),d.final()]));
  return exp>Date.now()&&/^[a-f0-9]{64}$/.test(proof)?{'x-studio-proof':proof}:null
 }catch{return null}
}
function setCookie(res,proof){
 res.setHeader('Set-Cookie','__Host-ost='+(proof?ticket(proof):'')+'; Path=/; Max-Age='+(proof?'28800':'0')+'; Secure; HttpOnly; SameSite=Strict')
}
async function db(auth,path,method='GET',body){
 let r;
 try{
  r=await fetch(config.url+path,{method,headers:{apikey:config.key,...auth,'Content-Type':'application/json',Prefer:'return=representation'},
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(6000),redirect:'error',cache:'no-store'});
  if(r.ok)return r.status===204?[]:await r.json()
 }catch{fail(503,'Нет связи с журналом заказов. Обновите список перед продолжением.')}
 if(r.status===409)fail(409,'Запись уже есть. Откройте её в журнале.');
 if([401,403].includes(r.status))fail(403,'Доступ к записи закрыт. Войдите в мастерскую заново.');
 fail(503,'Журнал временно недоступен. Проверьте заказ перед продолжением.')
}
async function owner(req){
 const a=session(req);
 check(a&&(await db(a,'ost_studio?select=id')).some(t=>t.id===true),'Войдите в мастерскую.',401);
 return a
}
async function order(a,id){
 check(uuid(id));
 const [o]=await db(a,'ost_orders?select=id,book,phase,created_at&id=eq.'+id);
 check(o,'Заказ не найден на этом устройстве.',404);
 return o
}
const slot=(id,page)=>'ost_jobs?order_id=eq.'+id+'&page=eq.'+page;
const job=async(a,id,page)=>(await db(a,slot(id,page)))[0];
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
   check(/^application\/json(?:;|$)/i.test(req.headers['content-type']||'') && req.headers['x-ost']==='3','Откройте страницу на сайте.',403);
   check(!req.headers.origin||req.headers.origin==='https://'+req.headers.host,'Доступ с другого сайта закрыт.',403);
   const p=req.body;
   check(p&&typeof p==='object'&&!Array.isArray(p));
   await handler(req,res,p)
  }catch(e){
   if(res.headersSent){res.end();return}
   res.status(e.http||500).json({error:e.http?e.message:'Временная ошибка. Проверьте журнал, прежде чем продолжать.'})
  }
 }
}
module.exports={hash,key,check,fail,uuid,media,receipt,session,setCookie,db,owner,order,slot,job,api,secure};
