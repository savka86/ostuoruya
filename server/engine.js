'use strict';
const {randomBytes,randomUUID,randomInt}=require('node:crypto');
const {emailOK,validId,ticket,validate,revision,ensure,publicInfo}=require('./policy');
const {inspect,payId,url,validTaxId,docLink}=require('./providers');
const {makeBook}=require('./pdf');
const hour=3600000,day=24*hour,week=7*day;
// One instance owns one private volume. The DB journal survives a process restart.
// All transitions for one order, including refunds and delivery, share the same lock.
function engine({db,cfg,pay,issue,mail,render=makeBook,clock=Date.now}){
 const active=new Map();
 let lastShopCheck=0,shopOK=false;
 function locked(id,work){
  const next=(active.get(id)||Promise.resolve()).catch(()=>{}).then(work);
  active.set(id,next);
  return next.finally(()=>{if(active.get(id)===next)active.delete(id)})
 }
 const change=(s,patch)=>db.update(s.id,patch);
 const read=(s,field)=>db.read(s.id,field)?.toString();
 const profile=s=>JSON.parse(read(s,'payload'));
 const later=(s,why)=>change(s,{attempts:s.attempts+1,fault:why,
  next:clock()+Math.min(300000,3000*2**Math.min(7,s.attempts))});
 const review=(s,fault)=>change(s,{phase:'review',next:0,redirect:null,fault});
 const refund=s=>change(s,{phase:'refunded',pdf:null,payload:null,redirect:null,link:null,
  fiscal:s.fiscal==='none'?'none':'adjust',fiscalURL:null,next:0,fault:s.fiscal==='none'?null:'check-refund',expires:clock()+day});
 async function ready(){
  if(!cfg.accept)return false;
  if(lastShopCheck+45000<=clock()){
   try{shopOK=await pay.verify()}catch{shopOK=false}
   lastShopCheck=clock()
  }
  return shopOK
 }
 function authorize(p){
  ticket(p);
  const s=db.get(p.id);
  ensure(s&&s.expires>clock()&&(db.match(s.proof,'owner:'+p.receipt)||db.match(s.link,'mail:'+p.receipt)),404,'Книга не найдена или истёк срок ссылки.');
  return s
 }
 function summary(s){
  return {id:s.id,book:s.book,phase:s.phase,until:s.until,
   redirect:s.phase==='waiting'?read(s,'redirect'):null,
   taxUrl:['ready','paid'].includes(s.phase)&&s.fiscal==='issued'?read(s,'fiscalURL'):null,
   mailProblem:s.bookMail==='error'}
 }
 const emailTag=address=>db.digest('recipient:'+address.toLowerCase());
 async function challenge(p,source){
  ensure(Object.keys(p).every(k=>['email','offer','consent','version'].includes(k))&&emailOK(p.email)&&
   p.offer===true&&p.consent===true&&p.version===revision);
  ensure(await ready(),503,'Приём заказов закрыт.');
  const id=randomUUID(),code=String(randomInt(100000,1000000));
  ensure(db.challenge(id,emailTag(p.email),db.digest('limit:'+source),clock(),
   db.digest('confirm:'+id+':'+code),revision),429,'Подождите минуту перед повтором. Доступно до восьми попыток в час.');
  try{await mail({type:'code',id,email:p.email,code})}
  catch{ensure(false,503,'Не удалось отправить код. Повторите через минуту.')}
  return {challengeId:id}
 }
 async function start(p,source){
  const data=validate(p);
  const fingerprint=db.digest(JSON.stringify(data));
  return locked(p.id,async()=>{
   let s=db.get(p.id);
   if(s){
    ensure(db.match(s.proof,'owner:'+p.receipt)&&s.fingerprint===fingerprint,409,'Параметры заказа изменились.');
    return summary(s)
   }
   ensure(await ready(),503,'Приём заказов закрыт.');
   const created=clock(),bucket=db.digest('limit:'+source);
   ensure(db.count(bucket,created-hour)<8,429,'Слишком много попыток. Откройте «Мои книги».');
   ensure(validId(p.challengeId)&&typeof p.passcode==='string'&&/^[0-9]{6}$/.test(p.passcode)&&
    db.confirm(p.challengeId,emailTag(p.email),p.passcode,clock(),revision),400,'Код не подошёл или устарел. Проверьте письмо или запросите новый код.');
   const code=randomBytes(32).toString('hex');
   s=db.insert({id:p.id,book:p.book,created,bucket,proof:db.digest('owner:'+p.receipt),link:db.digest('mail:'+code),
    payload:{...data,code},revision,fingerprint});
   return summary(await advance(s))
  })
 }
 async function notify(s,type){
  const field=type==='tax'?'taxMail':'bookMail';
  if(s[field]==='queued')return s;
  try{
   const {email,code}=profile(s);
   const target=type==='tax'?read(s,'fiscalURL'):cfg.origin+'/#book='+s.id+'.'+code;
   await mail({id:s.id,type,email,url:target});
   return change(s,{[field]:'queued'})
  }catch{return change(s,{[field]:'error'})}
 }
 async function fulfill(s){
  // Persist the attempt BEFORE the fiscal POST. Never resubmit an ambiguous sale.
  if(s.fiscal==='none'){
   s=change(s,{fiscal:'sending',next:clock()+15000});
   try{
    const r=await issue(s);
    if(validTaxId(r.id)&&r.link===docLink(cfg.inn,r.id)){
     s=change(s,{fiscal:'issued',fiscalId:r.id,fiscalURL:db.seal(s.id,'fiscalURL',r.link),providerId:r.providerId||null})
    }else s=change(s,{fiscal:'review',providerId:r.providerId||null})
   }catch{s=change(s,{fiscal:'review'})}
  }else if(s.fiscal==='sending')s=change(s,{fiscal:'review'});
  if(s.fiscal==='issued')s=await notify(s,'tax');
  // A fiscal or mail outage must never hold a paid book hostage.
  if(s.phase==='paid'){
   let pdf;
   try{pdf=await render(profile(s))}catch{return s.attempts>=5?review(s,'render'):later(s,'render')}
   const until=clock()+week;
   // One transaction publishes the complete PDF and its expiry together.
   const {code,email}=profile(s);
   s=change(s,{phase:'ready',until,expires:until,pdf:db.seal(s.id,'pdf',pdf),
    payload:db.seal(s.id,'payload',JSON.stringify({code,email})),attempts:0,next:clock()})
  }
  s=await notify(s,'book');
  const fail=[s.taxMail,s.bookMail].includes('error');
  if(fail&&s.attempts<8)return later(s,'mail');
  return change(s,{next:0,fault:fail?'check-mail':s.fiscal==='review'?'check-receipt':null})
 }
 async function advance(s){
  if(!s||s.expires<=clock())return s;
  if(s.phase==='opening'||s.phase==='waiting'){
   const opening=s.phase==='opening';
   if(opening&&!cfg.accept)return review(s,'reconcile-payment');
   if(opening&&clock()-s.created>=23*hour)return review(s,'reconcile-payment');
   let p;
   try{p=opening?await pay.create(s):await pay.lookup(s.payment)}
   catch{return later(s,'payment')}
   const state=inspect(p,s,cfg.shop);
   if(state==='review')return review(s,'payment-mismatch');
   if(opening)s=change(s,{payment:p.id});
   if(state==='void')return change(s,{phase:state,payload:null,redirect:null,next:0,fault:null});
   if(state==='refunded')return refund(s);
   if(state==='waiting'){
    const target=url(p);
    return change(s,{phase:'waiting',redirect:target?db.seal(s.id,'redirect',target):s.redirect,
     next:clock()+(clock()-s.created<1800000?15000:180000),fault:null,attempts:0})
   }
   // Keep the callback fast. A durable worker handles the receipt and book.
   return change(s,{phase:'paid',paid:clock(),redirect:null,next:clock(),attempts:0,expires:clock()+week,fault:null})
  }
  if(['paid','ready'].includes(s.phase))return fulfill(s);
  return s
 }
 async function webhook(event){
  const type=event?.event,obj=event?.object;
  if(!['payment.succeeded','payment.canceled','refund.succeeded'].includes(type))return;
  const id=type==='refund.succeeded'?obj?.payment_id:obj?.id;
  ensure(payId(id));const order=db.byPayment(id);
  if(!order)return;
  await locked(order,async()=>{
   const s=db.get(order);if(!s||s.phase==='refunded')return;
   if(type==='refund.succeeded'){
    const state=inspect(await pay.lookup(id),s,cfg.shop);
    if(state==='refunded')return refund(s);
    if(state==='review')return review(s,'refund-mismatch');
    ensure(false,503,'Ожидаем подтверждения возврата.')
   }
   if(s.phase==='waiting')await advance(s)
  })
 }
 async function tick(){
  db.prune(clock());
  for(const id of db.due(clock())){
   if(active.has(id))continue;
   await locked(id,async()=>{
    const s=db.get(id);if(s?.next&&s.next<=clock())await advance(s)
   })
  }
 }
 function download(p){
  const s=authorize(p);
  ensure(s.phase==='ready'&&s.paid&&s.until>clock(),409,'Скачивание закрыто.');
  const result=db.read(s.id,'pdf');ensure(result,503,'Файл недоступен.');return result
 }
 return {challenge,start,status:p=>summary(authorize(p)),tick,download,webhook,
  health:async()=>publicInfo(await ready(),cfg.seller,true)}
}
module.exports={engine};
