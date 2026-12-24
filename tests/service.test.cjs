'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {engine}=require('../server/engine');
const {ledger}=require('../server/ledger');
const {config}=require('../server/config');
const {revision}=require('../server/policy');
const {docLink,inspect,yookassa,mailer,fiscal,url}=require('../server/providers');
const {web,decorate}=require('../server/http');
const {PDFDocument}=require('pdf-lib');
const {makeBook}=require('../server/pdf');
const {ids,edition,forms}=require('../layout');
const origin='https://stories.invalid',shop='12345',inn='000000000000';
const input=()=>({id:randomUUID(),receipt:randomBytes(32).toString('hex'),book:4,name:'Лена',to:'Ленаҕа',obj:'Ленаны',
 email:'owner@example.invalid',consent:true,offer:true,version:revision});
const challengeFields=p=>({email:p.email,consent:p.consent,offer:p.offer,version:p.version});
function fixture(t,opts={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ost-test-')),key=randomBytes(32);
 let db=ledger(dir,key),now=Date.now();
 const cfg={accept:true,shop,origin,inn,...opts.cfg},jobs=[],inbox=[],bills=[];
 const p=input();
 const pay={verify:async()=>true,create:async s=>{
  const bill={id:randomUUID(),test:false,metadata:{product:'ost_book_v5',order_id:s.id,book:String(s.book)},
    status:'pending',amount:{currency:'RUB',value:'500.00'},recipient:{account_id:shop},
    confirmation:{confirmation_url:'https://yookassa.ru/checkout/'+randomUUID()}};
  bills.push(bill);return bill
 },lookup:async id=>bills.find(b=>b.id===id)};
 let renders=0;
 const build=()=>engine({cfg,db,clock:()=>now,pay,
   issue:async s=>{
    jobs.push(s.id);
    if(opts.timeout)throw Error('response lost');
    if(opts.uncertain)return {providerId:'123'};
    return {id:'receipt-test',link:docLink(inn,'receipt-test')}
   },
   mail:async o=>{
    if(o.type==='book'&&opts.failMail){opts.failMail--;throw Error('mail unavailable')}
    inbox.push(o)
   },
   render:async data=>{
    renders++;
    if(opts.failRender){opts.failRender--;throw Error('busy')}
    return opts.real?makeBook(data):Buffer.from('PDF '+data.name)
   }
 });
 let service=build();
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 async function verify(){
  Object.assign(p,await service.challenge(challengeFields(p),'loopback'),{passcode:inbox.at(-1)?.code});
  p.passcode=inbox.at(-1).code;
 }
 async function start(){await verify();return service.start(p,'loopback')}
 function paid(){
  const bill=bills[0];bill.status='succeeded';bill.paid=true;
  return {event:'payment.succeeded',object:{id:bill.id}}
 }
 return {get service(){return service},get db(){return db},get renders(){return renders},
  p,cfg,pay,jobs,inbox,bills,advance:ms=>{now+=ms},verify,start,paid,
  restart(){db.close();db=ledger(dir,key);service=build()},dir,
  async finish(){await start();await service.webhook(paid());await service.tick()}}
}
test('four books and no archived SKU, correct name forms, 37 complete local PDF pages',async()=>{
 assert.deepEqual(ids,[0,1,2,4]);assert.throws(()=>edition({book:3}));
 assert.deepEqual(forms('Лена'),['Ленаҕа','Ленаны']);
 const files=fs.readdirSync('dist/art');assert.equal(files.length,42);
 assert.equal(files.some(a=>/^(?:3|hero4)/.test(a)),false);
 for(const book of ids){
  const bytes=await makeBook({book,name:'Сүһүөх'});
  const doc=await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),book===4?10:9);
  for(const [i,page] of doc.getPages().entries()){
   assert.equal(page.getHeight(),595);assert.equal(page.getWidth(),i?842:420);
   assert.ok(page.node.Contents());
  }
 }
});
test('a configured host in Russia and approved processors are required even if sales flag is set',()=>{
 const env={PUBLIC_ORIGIN:origin,STORAGE_REGION:'RU',RU_HOST_CHECKED:'yes',STORAGE_KEY:randomBytes(32).toString('hex')};
 assert.equal(config(env).accept,false);
 for(const extra of [{VERCEL:'1'},{PUBLIC_ORIGIN:'https://demo.vercel.app'},{SALES_ENABLED:'yes'},{STORAGE_REGION:'JP'},{RU_HOST_CHECKED:'no'},{STORAGE_KEY:''}])
  assert.throws(()=>config({...env,...extra}));
 const html=fs.readFileSync('offer.html','utf8');
 assert.match(decorate(html),/Продажи закрыты/);
 assert.doesNotMatch(decorate(html,{publish:true,seller:'<demo>',contact:'help@example.invalid',origin}),/Продажи закрыты|<demo>|data-field=/);
});
test('preview never contacts providers, new checkout requires explicit consent, billable book and verified mail',async t=>{
 const f=fixture(t),s=f.service;
 f.cfg.accept=false;
 await assert.rejects(f.start());assert.equal(f.inbox.length,0);
 f.cfg.accept=true;
 for(const bad of [{photo:'anything'},{offer:false},{consent:false},{version:'old'},{email:''},{name:'*'},{book:3},{book:5},{book:'2'},{price:1},{}])
  await assert.rejects(s.start({...f.p,...bad},'loopback'));
 await f.verify();
 await assert.rejects(s.start({...f.p,email:'another@example.invalid'},'loopback'));
 for(let i=0;i<5;i++)await assert.rejects(s.start({...f.p,passcode:'000000'},'loopback'));
 await assert.rejects(s.start(f.p,'loopback'));await assert.rejects(f.verify());
 f.advance(61000);await f.verify();f.advance(600001);await assert.rejects(s.start(f.p,'loopback'));
 assert.equal(f.bills.length,0)
});
test('duplicate submissions, forged callback, closed browser, reboot and working private PDF link',async t=>{
 const f=fixture(t,{real:true}),p=f.p;await f.verify();
 const [a,b]=await Promise.all([f.service.start(p,'loopback'),f.service.start(p,'loopback')]);
 assert.equal(a.redirect,b.redirect);assert.equal(f.bills.length,1);
 await assert.rejects(f.service.start({...p,id:randomUUID()},'loopback'));
 await assert.rejects(f.service.start({...p,name:'Айтал'},'loopback'));
 await f.service.webhook({event:'payment.succeeded',object:{id:f.bills[0].id,paid:true}});
 assert.equal(f.service.status(p).phase,'waiting');assert.throws(()=>f.service.download(p));
 const event=f.paid();await Promise.all([f.service.webhook(event),f.service.webhook(event)]);
 assert.equal(f.service.status(p).phase,'paid');assert.equal(f.jobs.length,0);
 f.restart();await f.service.tick();await f.service.webhook(event);await f.service.tick();
 assert.deepEqual(f.jobs,[p.id]);assert.equal(f.renders,1);assert.equal(f.service.status(p).phase,'ready');
 assert.deepEqual(f.inbox.map(m=>m.type),['code','tax','book']);assert.equal(f.inbox[1].url,f.service.status(p).taxUrl);
 const [id,receipt]=f.inbox[2].url.split('#book=')[1].split('.');
 const downloaded=f.service.download({id,receipt});
 assert.equal((await PDFDocument.load(downloaded)).getPageCount(),10);
 assert.deepEqual(downloaded,f.service.download(p));
 assert.throws(()=>f.service.download({...p,receipt:'0'.repeat(64)}));
 assert.equal(f.db.read(id,'payload').toString().includes(p.name),false);
 for(const name of fs.readdirSync(f.dir)){
  const bytes=fs.readFileSync(path.join(f.dir,name));
  for(const secret of [p.email,p.name,p.receipt,receipt,'%PDF-'])assert.equal(bytes.includes(secret),false)
 }
 f.advance(7*86400000+1);assert.throws(()=>f.service.download(p));await f.service.tick();
 assert.equal(f.db.read(id,'pdf'),null);assert.equal(f.db.read(id,'payload'),null);assert.equal(f.db.get(id).link,null);
 assert.throws(()=>ledger(f.dir,randomBytes(32)));
});
test('polling without callbacks handles mail and renderer retries once, including after stopping new orders',async t=>{
 const f=fixture(t,{failMail:1,failRender:1});await f.start();f.paid();f.restart();f.cfg.accept=false;
 for(let i=0;i<6;i++){f.advance(31000);await f.service.tick()}
 assert.equal(f.renders,2);assert.equal(f.jobs.length,1);assert.equal(f.service.status(f.p).phase,'ready');
 assert.deepEqual(f.inbox.map(m=>m.type),['code','tax','book'])
});
test('cancellation and mismatch never authorize a download or a receipt',async t=>{
 for(const bad of [{status:'canceled'},{recipient:{account_id:'9'}},{amount:{currency:'RUB',value:'499.99'}},{test:true},{metadata:{}}]){
  const f=fixture(t);await f.start();const event=f.paid();Object.assign(f.bills[0],bad);
  await f.service.webhook(event);await f.service.tick();
  assert.equal(f.service.status(f.p).phase,bad.status?'void':'review');assert.equal(f.jobs.length,0);
  assert.throws(()=>f.service.download(f.p))
 }
});
test('full refund revokes both download keys, flags tax correction and purges the book',async t=>{
 const f=fixture(t);await f.finish();
 const event={event:'refund.succeeded',object:{payment_id:f.bills[0].id}};
 await assert.rejects(f.service.webhook(event));
 assert.ok(f.service.download(f.p));f.bills[0].refunded_amount={value:'500.00',currency:'RUB'};
 await f.service.webhook(event);await f.service.webhook(event);
 assert.throws(()=>f.service.download(f.p));assert.equal(f.db.read(f.p.id,'pdf'),null);
 assert.equal(f.db.issues()[0].fiscal,'adjust');assert.equal(f.jobs.length,1)
});
test('unconfirmed fiscal response never publishes a fake receipt and never resubmits blindly',async t=>{
 for(const options of [{timeout:true},{uncertain:true}]){
  const f=fixture(t,options);await f.finish();f.restart();f.advance(75000);await f.service.tick();
  assert.equal(f.jobs.length,1);assert.equal(f.service.status(f.p).taxUrl,null);
  assert.equal(f.db.issues()[0].fiscal,'review');assert.ok(f.service.download(f.p));
  assert.deepEqual(f.inbox.map(m=>m.type),['code','book'])
 }
});
test('payment and receipt requests omit child and customer data, mail is deduplicated',async()=>{
 const cfg={shop,inn,origin,shopKey:randomUUID(),npdKey:'demo',npdSecret:randomUUID(),from:'sender@example.invalid',contact:'support@example.invalid'};
 const p=input(),s={id:p.id,book:4,amount:50000,paid:Date.now(),payment:randomUUID(),fiscal:'sending'};
 const ok=o=>({ok:true,json:async()=>o});
 const pay=yookassa(cfg,async (path,options)=>{
  if(path.endsWith('/me'))return ok({account_id:shop,test:false,status:'enabled'});
  assert.equal(options.headers['Idempotence-Key'],p.id);assert.ok(!options.body.includes(p.email)&&!options.body.includes(p.name));
  return ok({id:s.payment,...JSON.parse(options.body),test:false,recipient:{account_id:shop},status:'pending'})
 });
 assert.ok(await pay.verify());assert.equal(inspect(await pay.create(s),s,shop),'waiting');
 assert.equal(url({confirmation:{confirmation_url:'https://yookassa.ru.example.invalid/'}}),null);
 const issue=fiscal(cfg,async(path,options)=>{
  const post=new URLSearchParams(options.body);
  assert.equal(post.get('amount'),'500.00');assert.equal(post.get('sync'),'1');
  assert.equal(post.has('email'),false);assert.equal(post.has('name'),false);
  return ok({requestId:55,aisReceiptId:'tax-demo',aisReceiptLink:docLink(inn,'tax-demo')})
 });
 const out=await issue(s);assert.equal(out.link,docLink(inn,'tax-demo'));
 const mail=mailer(cfg,async(path,options)=>{
  const {data}=JSON.parse(options.body);assert.equal(data.to.email,p.email);assert.ok(!options.body.includes(p.name));
  assert.equal(options.headers['Idempotency-Key'],'ost-tax-'+p.id);
  return ok({data:{id:'demo',status:'queued',recipients:[{email:p.email,status:'queued'}]}})
 });
 await mail({id:p.id,email:p.email,type:'tax',url:out.link});
 await assert.rejects(mail({id:p.id,email:p.email,type:'tax',url:origin}))
});
test('public HTTP only exposes the allowlist. Same-origin is required for private POSTs',async t=>{
 const f=fixture(t),server=web({service:f.service,cfg:f.cfg});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const root='http://127.0.0.1:'+server.address().port;
 for(const p of ['/server/ledger.js','/art-source.txt','/art/30.webp','/.env','/private.pdf'])
  assert.equal((await fetch(root+p)).status,404);
 for(const p of ['/','/privacy.html','/offer.html','/consent.html','/art/49.webp'])
  assert.equal((await fetch(root+p)).status,200);
 const post=(path,o,headers={})=>fetch(root+'/api/'+path,{method:'POST',body:JSON.stringify(o),headers:{'Content-Type':'application/json',...headers}});
 assert.equal((await post('orders',f.p)).status,403);
 assert.equal((await post('orders',f.p,{'x-ost':'5',origin:'https://other.invalid'})).status,403);
 assert.equal((await post('challenge',challengeFields(f.p),{'x-ost':'5',origin})).status,200);
 assert.equal((await post('orders',{data:'x'.repeat(25500)},{'x-ost':'5',origin})).status,413)
});
test('isolated encrypted legacy archive rejects credentials and overwrites',t=>{
 const {archive}=require('../server/archive');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ost-archive-')),key=randomBytes(32);
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const x={id:randomUUID(),book:0,price_rub:500,phase:'draft',created_at:new Date().toISOString()};
 const encode=item=>Buffer.from(JSON.stringify({drafts:[item],jobs:[]}));
 assert.throws(()=>archive({dir,key},encode({...x,receipt_hash:'example'})));
 assert.throws(()=>archive({dir,key},encode({...x,phase:'paid'})));
 assert.deepEqual(archive({dir,key},encode(x)),{drafts:1,jobs:0});
 assert.deepEqual(archive({dir,key}),{drafts:1,jobs:0});
 assert.throws(()=>archive({dir,key},encode(x)));
 assert.throws(()=>archive({dir,key:randomBytes(32)}));
 assert.equal(fs.readFileSync(path.join(dir,'legacy.enc')).includes(x.id),false)
});
