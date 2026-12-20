'use strict';
const {credential,hash,key}=require('./auth');
const {db,fail,check,uuid,secure,api}=require('./core');
const {randomUUID,timingSafeEqual}=require('node:crypto');
const origin='https://ostuoruya.vercel.app';
const query=(path,method,body)=>db({'x-book-engine':credential()},path,method,body);
const now=(seconds=0)=>new Date(Date.now()+1000*seconds).toISOString();
const route=id=>{check(uuid(id));return 'ost_sales?id=eq.'+id};
async function sale(id){return (await query(route(id)))[0]}
function equal(a,b){
 return typeof a==='string'&&typeof b==='string'&&a.length===b.length&&/^[\da-f-]+$/i.test(a)&&/^[\da-f-]+$/i.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
}
function token(p){
 check(uuid(p.id)&&typeof p.receipt==='string'&&/^[0-9a-f]{64}$/.test(p.receipt),'Заказ доступен в том браузере, в котором он создан.',403);
 return hash(p.receipt)
}
async function mine(p){
 const proof=token(p),s=await sale(p.id);
 check(s&&equal(proof,s.receipt_hash),'Заказ не найден на этом устройстве.',404);return s
}
async function lease(id,phase,force=false){
 const t=now();
 const url=route(id)+'&phase=eq.'+phase+'&lease_until=lte.'+t+(force?'':'&due_at=lte.'+t);
 return (await query(url,'PATCH',{lease:randomUUID(),lease_until:now(80)}))[0]
}
async function save(s,values,delay=0){
 const patch={...values,due_at:now(delay),lease_until:now(-1),lease:null};
 const [record]=await query(route(s.id)+'&lease=eq.'+s.lease,'PATCH',patch);
 check(record,'Статус обновляется. Повторите проверку.',409);return record
}
function pageRoute(id){check(uuid(id));return 'ost_pages?sale=eq.'+id}
const pages=id=>query(pageRoute(id)+'&order=page.asc');
const changePage=(id,page,changes)=>query(pageRoute(id)+'&page=eq.'+page,'PATCH',changes);
async function authorized(){
 if(!key())return false;
 try{return (await query('ost_engine?select=singleton'))[0]?.singleton===true}catch{return false}
}
module.exports={hash,key,uuid,origin,check,fail,equal,secure,api,query,now,route,sale,mine,token,lease,save,pages,changePage,authorized};
