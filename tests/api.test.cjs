'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {hash}=require('../lib/core');
const {trusted,find}=require('../lib/polza');
const host='ostuoruya.vercel.app',code=randomBytes(24).toString('hex'),proof=hash('ostuoruya-v3:'+code);
const id=randomUUID(),key=randomUUID(),rows=new Map();
const jpg='data:image/jpeg;base64,'+Buffer.from([255,216,255,...Array(900).fill(42)]).toString('base64');
const sample=Buffer.from(jpg.split(',')[1],'base64');
const args={id,book:4,page:0,attempt:randomUUID(),scene:jpg,portrait:jpg,confirm:true,consent:true};
let cookie='',spends=0,reads=0,cdn=0,paidMode='ok',lastInput;
process.env.POLZA_API_KEY=key;
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
global.fetch=async(url,opt)=>{
 const u=new URL(url),path=u.pathname,headers=opt.headers||{};
 const b=opt.body?JSON.parse(opt.body):{};
 if(u.hostname.endsWith('.supabase.co')){
  const own=headers['x-studio-proof']===proof;
  if(path.endsWith('/ost_studio'))return reply(own?[{id:true}]:[]);
  if(path.endsWith('/ost_orders'))return reply(own?[{id,book:4,phase:'draft'}]:[]);
  if(path.endsWith('/ost_jobs')){
   assert.ok(own);
   if(opt.method==='POST'){
    if(rows.has(b.page))return reply({},409);
    rows.set(b.page,{...b,state:b.state||'reserved'});
    return reply([b],201)
   }
   const j=rows.get(Number(u.searchParams.get('page').slice(3)));
   if(opt.method==='PATCH')Object.assign(j,b);
   return reply(j?[j]:[])
  }
 }
 if(u.hostname==='polza.ai'){
  assert.equal(headers.Authorization,'Bearer '+key);
  if(opt.method==='POST'){
   assert.equal(path,'/api/v1/media');spends++;lastInput=b;
   if(paidMode==='disconnect')throw Error('network');
   if(paidMode==='badgateway')return reply({},502);
   return reply({status:'pending',id:'gen_12345'})
  }
  reads++;
  if(path.endsWith('/media/gen_12345')){
   if(reads===1)return reply({},502);
   return reply({status:'completed',data:{url:'https://s3.polza.ai/f/img.jpg'}})
  }
  if(path.endsWith('/file_abc'))return reply({url:'https://s3.polza.ai/f/img.jpg'});
  if(path.endsWith('/media/aig_xyz'))return reply({status:'pending'});
  if(path.endsWith('/media/aig_data'))return reply({status:'completed',data:[{b64_json:sample.toString('base64')}]});
  if(path.endsWith('/files'))return reply({data:[{id:'file_abc',url:'PRIVATE',source:'GENERATION'}]});
  if(path.endsWith('/generations'))return reply({items:[{id:'gen_12345',prompt:'PRIVATE',status:'completed'}]})
 }
 if(u.hostname==='s3.polza.ai'){
  assert.equal(headers.Authorization,undefined);cdn++;
  if(cdn===1)return reply({},502);return new Response(sample)
 }
 throw Error('Offline test: unexpected endpoint')
};
async function call(route,body,over={}){
 const req={method:'POST',body,headers:{host,origin:'https://'+host,'content-type':'application/json','x-ost':'3',cookie,...over}};
 const res={code:200,headers:{},chunks:[],status(n){this.code=n;return this},setHeader(k,v){this.headers[k]=v},json(v){this.body=v},write(v){this.chunks.push(v)},end(){this.bytes=Buffer.concat(this.chunks)}};
 await require('../api/'+route)(req,res);return res
}
test('Only the owner can access history or reserve a paid slot',async()=>{
 assert.equal((await call('status',{action:'history'})).code,401);
 assert.equal((await call('generate',args)).code,401);
 assert.equal((await call('studio',{action:'login',code:randomBytes(24).toString('hex')})).code,401);
 assert.equal((await call('studio',{action:'login',code},{origin:'https://example.net'})).code,403);
 const r=await call('studio',{action:'login',code});
 assert.equal(r.code,200);cookie=r.headers['Set-Cookie'].split(';')[0];assert.match(r.headers['Set-Cookie'],/HttpOnly/);
 assert.equal(cookie.includes(code)||cookie.includes(proof)||cookie.includes(key),false);
 assert.equal((await call('studio',{action:'session'})).body.owner,true);
 assert.equal((await call('generate',{...args,confirm:false})).code,400);
 assert.equal((await call('generate',{...args,consent:false})).code,400);
 assert.equal((await call('generate',{...args,portrait:null})).code,400);
 assert.equal((await call('generate',{...args,page:22})).code,409);
 assert.equal(spends,0)
});
test('Two tabs submit one page only once and receive one reusable ID',async()=>{
 await Promise.all([call('generate',args),call('generate',{...args,attempt:randomUUID()})]);
 const r=await call('generate',{...args,attempt:randomUUID()});
 assert.equal(spends,1);assert.equal(r.body.id,'gen_12345');assert.equal(r.body.existing,true);
 assert.equal(lastInput.async,true);assert.equal(lastInput.input.images.length,2);
 assert.equal(lastInput.input.images[1].data,jpg);assert.equal(lastInput.input.aspect_ratio,'3:4');
 assert.match(lastInput.input.prompt,/IMAGE 2/);assert.match(lastInput.input.prompt,/eyes?|eye shape/)
});
test('GET status and image recover after separate 502s, no replay of POST',async()=>{
 const r=await call('status',{action:'restore',id,page:0});
 assert.deepEqual(r.bytes,sample);assert.equal(r.headers['Content-Type'],'image/jpeg');
 assert.equal(reads,2);assert.equal(cdn,2);assert.equal(rows.get(0).state,'complete');assert.equal(spends,1)
});
test('Ambiguous POST is blocked until manual resolution even after a refresh',async()=>{
 for(const [page,mode] of [[1,'disconnect'],[2,'badgateway']]){
  paidMode=mode;const initial=spends;
  const r=await call('generate',{...args,page,attempt:randomUUID()});
  assert.equal(r.body.state,'unknown');assert.equal(lastInput.input.aspect_ratio,'4:3');
  assert.equal((await call('generate',{...args,page,attempt:randomUUID()})).body.existing,true);
  assert.equal(spends,initial+1);
  assert.equal((await call('status',{action:'bind',confirm:true,page,id,ref:'file_abc'})).body.saved,true);
  assert.equal(rows.get(page).provider_id,'file_abc');assert.equal(spends,initial+1)
 }
});
test('Files, history, base64, pending status and private links',async()=>{
 const prev=spends;
 for(const action of ['history','files']){
  const r=await call('status',{action});assert.equal(r.body.items.length,1);assert.equal(JSON.stringify(r.body).includes('PRIVATE'),false)
 }
 assert.equal((await call('status',{action:'find',ref:'aig_xyz'})).code,202);
 assert.deepEqual((await call('status',{action:'find',ref:'aig_data'})).bytes,sample);
 assert.deepEqual((await call('status',{action:'find',ref:'file_abc'})).bytes,sample);
 assert.equal((await call('status',{action:'download',id,receipt:randomBytes(32).toString('hex'),ref:'aig_data',page:0})).code,404);
 assert.equal(find({input:{images:[{data:jpg}]}}),undefined);
 assert.throws(()=>trusted('https://unrelated.example/pic.jpg'));assert.throws(()=>trusted('http://s3.polza.ai/f/img.jpg'));
 assert.equal(spends,prev)
});
test('Old cover lookup never silently chooses between different outputs',async()=>{
 const {previous}=require('../lib/polza');
 const one={id:'file_1',status:'AI_GENERATION'},two={id:'file_2',status:'AI_GENERATION'};
 assert.equal(previous([one,two],[]).ref,null);
 assert.equal(previous([one],[]).ref,one.id);
 assert.equal(previous([{...one,status:'USER_UPLOAD'}],[]).ref,null);
 assert.equal(previous([one,{...two,previous:true}],[]).ref,two.id);
 assert.equal(previous([],[{id:'gen_image',title:'google/gemini-2.5-flash-image',status:'completed'}]).ref,'gen_image');
 const prev=spends;
 const r=await call('status',{action:'previous'});
 assert.equal(r.body.ref,'file_abc');
 assert.equal(spends,prev)
});
