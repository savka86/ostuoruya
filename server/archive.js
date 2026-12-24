'use strict';
// An isolated, encrypted archive, never used to open payments or to deliver orders.
const {config}=require('./config');
const {validId}=require('./policy');
const {createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');
const {join}=require('node:path');
const fs=require('node:fs');
const exact=(x,keys)=>Object.keys(x).sort().join(',')===keys.slice().sort().join(',');
function validate(data){
 if(!exact(data,['drafts','jobs'])||!Array.isArray(data.drafts)||!data.drafts.length||!Array.isArray(data.jobs))throw Error();
 const items=new Map();
 for(const x of data.drafts){
  if(!exact(x,['id','book','price_rub','phase','created_at'])||!validId(x.id)||items.has(x.id)||
    ![0,1,2,3,4].includes(x.book)||x.price_rub!==500||!['draft','cancelled','waiting'].includes(x.phase)||!Date.parse(x.created_at))throw Error();
  items.set(x.id,x.book)
 }
 for(const x of data.jobs){
  if(!exact(x,['order_id','book','page','state','created_at'])||!items.has(x.order_id)||items.get(x.order_id)!==x.book||
     !Number.isInteger(x.page)||x.page<0||x.page>28||!Date.parse(x.created_at)||
     !['reserved','accepted','unknown','rejected','failed','complete'].includes(x.state))throw Error()
 }
 return {drafts:items.size,jobs:data.jobs.length}
}
function archive({dir,key},input){
 const file=join(dir,'legacy.enc'),aad=Buffer.from('ostuoruya-legacy-v5');
 if(input){
  if(input.length>1048576)throw Error();
  validate(JSON.parse(input));
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(aad);
  const bytes=Buffer.concat([c.update(input),c.final()]);
  fs.writeFileSync(file,Buffer.concat([iv,c.getAuthTag(),bytes]),{mode:0o600,flag:'wx',flush:true})
 }
 const buf=fs.readFileSync(file);
 const d=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
 d.setAAD(aad);d.setAuthTag(buf.subarray(12,28));
 const restored=Buffer.concat([d.update(buf.subarray(28)),d.final()]);
 if(input&&!input.equals(restored))throw Error();
 return validate(JSON.parse(restored))
}
if(require.main===module){
 try{
  const c=config(process.env);process.umask(0o077);
  if(!['--read','--check'].includes(process.argv[2]))throw Error();
  console.log(archive(c,process.argv[2]==='--read'?fs.readFileSync(0):null))
 }catch{console.error('Проверьте конфигурацию, источник и наличие архива. Перезапись закрыта.');process.exitCode=1}
}
module.exports={archive};
