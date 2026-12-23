'use strict';
// This file never opens a network connection. Every provider uses an in-memory test double.
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const fs=require('node:fs'),sharp=require('sharp');
const {indices}=require('../lib/production'),yoo=require('../lib/yookassa');
const {credential}=require('../lib/auth');
const ai=require('../lib/polza');
const host='ostuoruya.vercel.app',shop='123456';
process.env.POLZA_API_KEY=randomUUID();
process.env.YOOKASSA_SHOP_ID=shop;
process.env.OST_SALES_ENABLED='true';
process.env.YOOKASSA_SECRET_KEY='demo'+randomUUID();
const sales=new Map(),pages=new Map(),bills=new Map(),orders=new Map(),outputs=new Map();
let portrait,postCount=0,probeCount=0,gatewayAttempts=0,timeout=false,badgateway=false,interrupted=false,uploads=0,balance=5000;
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'content-type':'application/json'}});
const fresh=book=>({id:randomUUID(),receipt:randomBytes(32).toString('hex'),book,photo:portrait,consent:true});
function db(u,m,b,h){
 assert.equal(h['x-book-engine'],credential());
 const eq=k=>u.searchParams.get(k)?.slice(3);
 const route=u.pathname;
 if(route.endsWith('/ost_engine'))return json([{singleton:true}]);
 if(route.endsWith('/rpc/ost_checkout')){
  if(sales.has(b.p_id))return json('existing');
  const total=indices(b.p_book).length;
  if(b.p_funds<b.p_unit*total)return json('funds');
  sales.set(b.p_id,{id:b.p_id,receipt_hash:b.p_receipt,input_hash:b.p_input,book:b.p_book,amount:50000,phase:'opening',created_at:new Date().toISOString(),lease_until:0,due_at:0,ticket:randomUUID(),total});
  return json('created')
 }
 if(route.endsWith('/ost_sales')){
  const sale=eq('payment_id')?[...sales.values()].find(s=>s.payment_id===eq('payment_id')):sales.get(eq('id'));
  if(!sale)return json([]);
  if(m==='PATCH'){
   if(eq('phase')&&eq('phase')!==sale.phase||eq('lease')&&eq('lease')!==sale.lease)return json([]);
   for(const k of ['due_at','lease_until'])if(eq(k)&&+new Date(sale[k])>Date.now())return json([]);
   Object.assign(sale,b)
  }
  return json([sale])
 }
 if(route.endsWith('/ost_pages')){
  if(m==='POST'){
   assert.equal(sales.get(b.sale).phase,'running');
   const k=b.sale+'-'+b.page;
   if(pages.has(k))return json({},409);
   pages.set(k,{...b,state:'reserved'});return json([pages.get(k)],201)
  }
  const a=[...pages.values()].filter(x=>x.sale===eq('sale')&&(!eq('page')||x.page===+eq('page')));
  if(m==='PATCH')a.forEach(x=>Object.assign(x,b));return json(a)
 }
 throw Error('unhandled database call')
}
global.fetch=async (input,opt={})=>{
 const u=new URL(input),m=opt.method||'GET',h=opt.headers||{},b=typeof opt.body==='string'?JSON.parse(opt.body):{};
 if(u.hostname.endsWith('.supabase.co'))return db(u,m,b,h);
 if(u.hostname==='api.yookassa.ru'){
  assert.match(h.Authorization,/^Basic /);
  if(u.pathname==='/v3/me')return json({account_id:shop,status:'enabled',test:false,currency:'RUB'});
  if(m==='POST'){
   assert.equal(u.pathname,'/v3/payments');assert.equal(b.amount.value,'500.00');assert.equal(b.amount.currency,'RUB');
   assert.equal(b.capture,true);assert.equal(h['Idempotence-Key'],b.metadata.order_id);
   assert.equal(b.confirmation.return_url,'https://'+host+'/?order='+b.metadata.order_id+'#order');
   assert.ok(!opt.body.includes('data:image')&&!opt.body.includes('receipt'));
   gatewayAttempts++;
   const order=b.metadata.order_id;
   const id=orders.get(order)||randomUUID();
   if(!orders.has(order)){
    orders.set(order,id);bills.set(id,{...b,id,test:false,recipient:{account_id:shop},paid:false,status:'pending',confirmation:{confirmation_url:'https://yoomoney.ru/pay/'+id}})
   }
   if(interrupted){interrupted=false;throw Error('response lost')}
   return json(bills.get(id))
  }
  return json(bills.get(u.pathname.split('/').pop()))
 }
 if(u.hostname==='polza.ai'){
  assert.equal(h.Authorization,'Bearer '+process.env.POLZA_API_KEY);
  if(u.pathname.endsWith('/balance'))return json({available:String(balance)});
  if(u.pathname.endsWith('/storage/upload')){
   uploads++;
   assert.equal(opt.body.get('storagePolicy'),'TEMP_UPLOAD');
   return json({id:'file_test',url:'https://s3.polza.ai/f/img.jpg',fileType:'IMAGE',storagePolicy:'TEMP_UPLOAD',source:'USER_UPLOAD'})
  }
  if(u.pathname.endsWith('/storage/files/file_test'))return json({id:'file_test',source:'USER_UPLOAD',storagePolicy:'TEMP_UPLOAD',url:'https://s3.polza.ai/f/img.jpg'});
  if(m==='POST'){
   assert.equal(u.pathname,'/api/v1/media');
   postCount++;
   if(timeout){timeout=false;throw Error('lost response')}
   assert.equal(b.async,true);assert.equal(b.input.images.length,2);
   assert.equal(b.input.images[1].data,'https://s3.polza.ai/f/img.jpg');
   const scene=b.input.images[0].data;
   assert.ok(scene.startsWith('https://'+host+'/scene/'));
   const file=new URL(scene).pathname.split('/').pop(),id='gen_'+randomUUID();
   outputs.set(id,fs.readFileSync('dist/scene/'+file));
   return json({id,status:'pending'})
  }
  probeCount++;if(badgateway){badgateway=false;return json({},502)}
  const data=outputs.get(u.pathname.split('/').pop());
  return json({status:'completed',data:{b64_json:data.toString('base64')}})
 }
 throw Error('unexpected network request')
};
async function call(route,body={},headers={}){
 const req={method:'POST',headers:{host,origin:'https://'+host,'content-type':'application/json','x-ost':'4',...headers},body};
 const res={code:200,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(v){this.body=v},end(v){this.bytes=v}};
 await require('../api/'+route)(req,res);return res
}
function settle(r){
 const s=sales.get(r.id),bill=bills.get(s.payment_id);
 bill.status='succeeded';bill.paid=true;
 return {event:'payment.succeeded',object:{id:bill.id,status:'succeeded',paid:true}}
}
const tick=s=>{s.due_at=0;return call('worker',{id:s.id,ticket:s.ticket})};
test('Live checkout must be configured; missing shop, funds and consent never upload a photo',async()=>{
 portrait='data:image/jpeg;base64,'+(await sharp({create:{width:768,height:768,channels:3,background:'#afa7f0'}}).jpeg().toBuffer()).toString('base64');
 const saved=process.env.YOOKASSA_SECRET_KEY;
 delete process.env.YOOKASSA_SECRET_KEY;
 assert.equal((await call('orders',fresh(0))).code,503);
 process.env.YOOKASSA_SECRET_KEY=saved;
 assert.equal((await call('orders',{...fresh(0),consent:false})).code,400);
 assert.equal((await call('orders',fresh(0),{origin:'https://example.org'})).code,403);
 delete process.env.OST_SALES_ENABLED;
 assert.equal((await call('orders',fresh(0))).code,503);
 process.env.OST_SALES_ENABLED='true';
 assert.equal((await call('orders',fresh(3))).code,400);
 balance=0;assert.equal((await call('orders',fresh(0))).code,503);balance=5000;
 assert.equal(uploads+postCount+gatewayAttempts,0)
});
test('Return URL, fake callback, wrong amount, wrong shop and sandbox cannot authorize production',async()=>{
 const r=fresh(4);
 const res=await call('orders',r);assert.equal(res.code,200);assert.equal(res.body.phase,'waiting');
 const s=sales.get(r.id),p=bills.get(s.payment_id);
 const fake={event:'payment.succeeded',object:{id:p.id,status:'succeeded',paid:true}};
 await call('webhook',fake);await call('status',{...r,paid:true,phase:'running',resume:true});await tick(s);
 assert.equal(s.phase,'waiting');assert.equal(postCount,0);
 assert.equal((await call('worker',{id:r.id,ticket:randomUUID()})).code,403);
 assert.equal((await call('status',{...r,receipt:fresh(1).receipt})).code,404);
 assert.equal((await call('page',{...r,page:0})).code,409);
 const valid={...p,status:'succeeded',paid:true};
 assert.equal(yoo.phase(s,valid),'running');
 for(const bad of [{test:true},{paid:false},{amount:{currency:'RUB',value:'5.00'}},{amount:{currency:'USD',value:'500.00'}},{metadata:{...p.metadata,order_id:randomUUID()}},{recipient:{account_id:'777'}},{id:randomUUID()},{refunded_amount:{value:'500.00'}}]){
  assert.notEqual(yoo.phase(s,{...valid,...bad}),'running')
 }
 assert.equal(yoo.url({confirmation:{confirmation_url:'https://yoomoney.ru.example.org/evil'}}),null)
});
test('One payment after an interrupted redirect and repeated checkout',async()=>{
 const r=fresh(1),cnt=uploads,count=bills.size;
 interrupted=true;
 assert.equal((await call('orders',r)).code,503);
 const x=await call('orders',r);assert.equal(x.body.phase,'waiting');
 const y=await call('orders',r);assert.equal(x.body.redirect,y.body.redirect);
 assert.equal(bills.size-count,1);assert.equal(uploads-cnt,1);assert.equal(postCount,0)
});
test('4 complete books, including concurrent callbacks, closed browser, missing webhook, 502 and re-download',async()=>{
 const baseline=postCount;badgateway=true;
 for(const b of [0,1,2,4]){
  const r=fresh(b);
  const x=await call('orders',r);
  assert.equal(x.body.phase,'waiting');
  const s=sales.get(r.id),event=settle(r);
  if(b!==3)await Promise.all([call('webhook',event),call('webhook',event)]);
  for(let n=0;n<28&&s.phase!=='ready';n++){
   s.due_at=0;
   await Promise.all([call('worker',{id:s.id,ticket:s.ticket}),call('worker',{id:s.id,ticket:s.ticket})])
  }
  assert.equal(s.phase,'ready','book '+b);
  assert.equal(s.file_id,null);
  const out=await call('status',r);
  assert.equal(out.body.done,indices(b).length);
  assert.ok(!JSON.stringify(out.body).includes('gen_'));
  const prev=postCount;
  await call('webhook',event);await tick(s);
  for(const page of indices(b)){
   const img=await call('page',{...r,page});
   assert.equal(img.code,200);assert.equal(ai.mime(img.bytes),'image/jpeg')
  }
  if(b===3)assert.equal((await call('page',{...r,page:27})).code,404);
  assert.equal(postCount,prev)
 }
 assert.equal(postCount-baseline,37);assert.ok(probeCount>74)
});
test('A missing paid provider ID cannot silently cause a new bill',async()=>{
 const r=fresh(2);await call('orders',r);const s=sales.get(r.id);
 await call('webhook',settle(r));const before=postCount;timeout=true;
 await tick(s);await tick(s);await tick(s);
 assert.equal(s.phase,'review');assert.equal(postCount-before,1);
 assert.equal((await call('generate',r)).code,410)
});
