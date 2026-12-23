'use strict';
const sharp=require('sharp');
const {randomUUID}=require('node:crypto');
const {faces,layout}=require('../geometry');
const db=require('./store'),pay=require('./yookassa'),ai=require('./polza');
const {request}=require('./illustrate');
const {check,now,query,save}=db;
const salesEnabled=()=>process.env.OST_SALES_ENABLED==='true';
const indices=b=>faces[b].flatMap((f,i)=>f?[i]:[]);
const age=s=>(Date.now()-Date.parse(s.created_at))/1000;
const unit=()=>{const n=Number(process.env.POLZA_IMAGE_KOPECKS||290);return Number.isSafeInteger(n)&&n>0?n:290};
async function prepareJPEG(value){
 check(typeof value==='string'&&value.length<=1100000&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(value),'Проверьте портрет.');
 try{
  const c=sharp(Buffer.from(value.slice(23),'base64'),{limitInputPixels:1000000,failOn:'error'});
  const m=await c.metadata();
  check(m.format==='jpeg'&&m.width===768&&m.height===768);
  return await c.jpeg({quality:94}).toBuffer()
 }catch{db.fail(400,'Не удалось подготовить портрет. Выберите другое фото.')}
}
async function cropResult(book,page,bytes){
 const img=sharp(bytes,{limitInputPixels:25000000});
 const m=await img.metadata(),f=layout(book,page),[x,y,w,h]=faces[book][page];
 const ratio=m.width/m.height,native=f.source/298,frame=f.w/f.h;
 const padded=Math.abs(ratio-frame)<Math.abs(ratio-native);
 check(Math.min(m.width,m.height)>=256&&Math.abs(ratio/(padded?frame:native)-1)<.075,'Неверный формат иллюстрации.',422);
 const kx=m.width/(padded?f.w:f.source),ky=m.height/(padded?f.h:298),side=Math.max(w,h)*3.65;
 const left=Math.round((x-side/2+(padded?f.x:0))*kx),top=Math.round((y-side/2+(padded?f.y:0))*ky);
 return img.extract({left,top,width:Math.round(side*kx),height:Math.round(side*ky)})
  .resize(480,480,{fit:'fill'}).jpeg({quality:96}).toBuffer()
}
async function open(p,bucket){
 const receipt=db.token(p);
 check(Number.isInteger(p.book)&&!!faces[p.book]&&p.consent===true,'Выберите сказку и подтвердите разрешение на обработку фото.');
 check(pay.configured()&&await db.authorized(),'Оплата пока недоступна.',503);
 let s=await db.sale(p.id);
 const binding=db.hash(p.id+'/'+p.book+'/'+p.photo);
 if(!s){
  check(salesEnabled(),'Продажи ещё не открыты.',503);
  check(p.book!==3,'Эта сказка пока не продаётся.',400);
  check(await pay.enabled(),'Приём платежей пока закрыт.',503);
  const photo=await prepareJPEG(p.photo);
  const result=await query('rpc/ost_checkout','POST',{p_id:p.id,p_book:p.book,p_receipt:receipt,
   p_input:binding,p_bucket:bucket,p_funds:await ai.balance(),p_unit:unit()});
  check(result!=='slow','Уже оформлено несколько заказов. Откройте «Мои книги».',429);
  check(result!=='funds','Сейчас недостаточно средств для обработки всей книги. Оплата закрыта, деньги не списаны.',503);
  s=await db.sale(p.id);
  if(result==='created'&&s?.phase==='opening')return begin(s,photo)
 }
 check(s&&db.equal(receipt,s.receipt_hash)&&s.book===p.book&&db.equal(binding,s.input_hash),'Для этой книги уже есть заказ. Откройте «Мои книги».',409);
 if(s.phase==='opening'){check(salesEnabled(),'Продажи ещё не открыты.',503);return begin(s,await prepareJPEG(p.photo))}
 return refresh(s,true)
}
async function begin(row,photo){
 const s=await db.lease(row.id,'opening',true);
 if(!s)return {sale:row};
 try{
  if(age(s)>=23*3600)return {sale:await save(s,{phase:'void',file_id:null})};
  if(!s.file_id){
   if(!photo)return {sale:await save(s,{phase:'void'})};
   const file_id=await ai.upload(photo);
   const [record]=await query(db.route(s.id)+'&lease=eq.'+s.lease,'PATCH',{file_id});
   check(record,'Подготовка заказа прервана.',409);s.file_id=file_id
  }
  // A retry always reuses the same order ID, request body and YooKassa idempotence key.
  const p=await pay.create(s);
  check(pay.matches(s,p),'Не удалось проверить реквизиты платежа. Повторно платить не нужно.',503);
  const next=await save(s,{phase:'waiting',payment_id:p.id},0);
  return {sale:next,redirect:p.status==='pending'?pay.url(p):null}
 }catch(e){
  await save(s,s.file_id?{problem:'checkout'}:{phase:'void',problem:'photo'},5).catch(()=>{});
  throw e
 }
}
async function confirm(row,force=false){
 const s=await db.lease(row.id,'waiting',force);
 if(!s)return {sale:await db.sale(row.id)};
 try{
  const p=await pay.payment(s.payment_id),phase=pay.phase(s,p);
  if(phase==='waiting'){
   const next=await save(s,{},age(s)>1800?300:7);
   return {sale:next,redirect:p.status==='pending'&&age(s)<22*3600?pay.url(p):null}
  }
  if(phase==='running'){
   if(!s.file_id||age(s)>23*3600)return {sale:await save(s,{phase:'review',problem:'expired-input',paid_at:now()})};
   return {sale:await save(s,{phase,problem:null,paid_at:now()})}
  }
  return {sale:await save(s,{phase,problem:phase==='review'?'mismatch':null,file_id:null})}
 }catch(e){await save(s,{},20).catch(()=>{});throw e}
}
async function submitPage(s,page,portrait){
 // The unique INSERT is the only permission to spend for this page.
 // A timeout may already have incurred a fee. Never replay a model POST.
 try{await query('ost_pages','POST',{sale:s.id,page})}catch(e){if(e.http===409)return;throw e}
 let reply;
 try{
  const scene=db.origin+'/scene/'+s.book+page+'.jpg';
  reply=await ai.submit(request({page,scene,portrait},s))
 }catch{}
 if(!reply?.id){await db.changePage(s.id,page,{state:'review'});return}
 // Only save the same ID again after an ambiguous database response.
 const fields={request_id:reply.id,state:'pending'};
 try{await db.changePage(s.id,page,fields)}catch{await db.changePage(s.id,page,fields)}
}
async function collect(s,j){
 const x=await ai.result(j.request_id);
 if(x.pending)return;
 if(x.failed){await db.changePage(s.id,j.page,{state:'review'});return}
 await cropResult(s.book,j.page,x.bytes);
 await db.changePage(s.id,j.page,{state:'done'})
}
async function produce(row){
 const start=Date.now();
 const s=await db.lease(row.id,'running');
 if(!s)return await db.sale(row.id);
 try{
  check(s.paid_at&&s.payment_id&&s.file_id,'Нет подтверждения платежа.',403);
  const all=indices(s.book);
  let jobs=await db.pages(s.id);
  const stopped=j=>j.state==='review'||j.state==='reserved';
  if(jobs.some(stopped)||age(s)>23.8*3600)return save(s,{phase:'review',problem:'interrupted'});
  const pending=jobs.filter(j=>j.state==='pending');
  if(pending.length){
   // Try several independent downloads. An unavailable link is retried by ID on the next tick.
   const outcome=await Promise.allSettled(pending.slice(0,4).map(j=>collect(s,j)));
   jobs=await db.pages(s.id);
   if(jobs.some(stopped))return save(s,{phase:'review',problem:'provider'});
   if(outcome.some(x=>x.status==='rejected'))return save(s,{problem:'reading'},14);
  }
  const done=jobs.filter(j=>j.state==='done');
  if(all.every(i=>done.some(j=>j.page===i))&&done.length===s.total){
   return save(s,{phase:'ready',file_id:null,problem:null,ready_at:now()})
  }
  const remaining=all.filter(i=>!jobs.some(j=>j.page===i)),capacity=4-jobs.filter(j=>j.state==='pending').length;
  if(Date.now()-start>11000)return save(s,{},1);
  if(remaining.length&&capacity>0&&(!pending.length||done.length>0)){
   const current=await pay.payment(s.payment_id);
   if(pay.phase(s,current)!=='running')return save(s,{phase:pay.phase(s,current)==='refunded'?'refunded':'review',problem:'payment'});
   if(await ai.balance()<unit()*remaining.length)return save(s,{problem:'waiting-funds'},60);
   const photo=await ai.photoURL(s.file_id);
   const tasks=await Promise.allSettled(remaining.slice(0,Math.min(capacity,jobs.length?4:1)).map(i=>submitPage(s,i,photo)));
   if(tasks.some(x=>x.status==='rejected'))return save(s,{problem:'write'},20)
  }
  return save(s,{problem:null},5)
 }catch(e){await save(s,{problem:'retry'},25).catch(()=>{});throw e}
}
async function refresh(row,force=false){
 if(row.phase==='opening'){
  if(row.file_id&&Date.parse(row.lease_until)<=Date.now())return begin(row);
  return {sale:row}
 }
 const x=row.phase==='waiting'?await confirm(row,force):{sale:row};
 if(x.sale.phase==='running')x.sale=await produce(x.sale);
 return x
}
async function summary(x){
 const s=x.sale,rows=['ready','running','review'].includes(s.phase)?await db.pages(s.id):[];
 return {id:s.id,book:s.book,phase:s.phase,total:s.total,done:rows.filter(r=>r.state==='done').length,
  paid:!!s.paid_at,redirect:x.redirect||null,created:s.created_at,ready:s.ready_at,
  preparing:s.phase==='opening'&&(!s.file_id&&Date.parse(s.lease_until)<=Date.now())?'restart':undefined}
}
module.exports={salesEnabled,open,refresh,summary,confirm,produce,cropResult,indices,unit};
