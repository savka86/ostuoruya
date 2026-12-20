'use strict';
const {key,fail,check,media,hash}=require('./core');
const base='https://polza.ai/api/v1/';
const max=15*1024*1024;
const pause=t=>new Promise(r=>setTimeout(r,t));
const transient=s=>[408,425,429,500,502,503,504,522,524].includes(s);
async function read(r,limit){
 check(!(Number(r.headers.get('content-length'))>limit),'Файл слишком большой. Скачайте его из Polza.ai.',413);
 const chunks=[];let total=0;
 for await(const part of r.body){
  total+=part.length;
  check(total<=limit,'Размер ответа превышает допустимый. Проверьте заказ позже.',413);
  chunks.push(part)
 }
 return Buffer.concat(chunks)
}
// Only GETs are replayable. In particular a network error after sending POST is ambiguous.
async function get(url,auth=false,depth=0,deadline=Date.now()+17500){
 check(depth<=3&&deadline>Date.now(),'Срок ожидания истёк. Попробуйте открыть готовый рисунок снова.',503);
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(url,{headers:auth?{Authorization:'Bearer '+key()}:undefined,
    redirect:'manual',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,deadline-Date.now()))),cache:'no-store'});
   if(!auth&&[301,302,303,307,308].includes(r.status)&&r.headers.get('location')){
    const next=trusted(new URL(r.headers.get('location'),url).href);
    return get(next,false,depth+1,deadline)
   }
   if(r.ok){
    const bytes=await read(r,auth?max*1.5:max);
    return auth?JSON.parse(bytes.toString('utf8')):bytes
   }
   await r.body?.cancel();
   if(auth&&[401,403].includes(r.status))fail(403,'Проверьте доступ ключа Polza.ai к этой операции.');
   if(!transient(r.status))fail(404,'Рисунок недоступен по этому ID. Проверьте заказ позже.');
  }catch(e){if(e.http)throw e}
  if(i===2||Date.now()+700>=deadline)break;
  await pause(300*(i+1))
 }
 fail(503,'Polza.ai временно не отдаёт результат. Откройте заказ повторно. Новый рисунок не заказывался.')
}
function trusted(address){
 let u;try{u=new URL(address)}catch{fail(422,'У результата нет корректной ссылки.')}
 check(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
  (['s3.polza.ai','cdn.polza.ai','files.polza.ai','storage.polza.ai'].includes(u.hostname)||
  u.hostname==='polza.ai'&&/^\/(f|files|storage)\//.test(u.pathname)),
  'Рисунок временно недоступен.',422);
 return u.href
}
function mime(b){
 if(b.length>16&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.length>24&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
 if(b.length>16&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp'
}
function find(o,depth=0){
 if(!o||depth>8)return;
 if(typeof o==='string'){
  if(/^https:\/\//i.test(o))return {url:o};
  if(/^data:image\/(?:jpeg|png|webp);base64,/i.test(o))return {inline:o.split(',')[1]};
  if(/^(?:\/9j\/|iVBORw0KGgo|UklGR)/.test(o))return {inline:o};
  return
 }
 if(typeof o!=='object')return;
 if(typeof o.b64_json==='string'&&o.b64_json.length>20)return {inline:o.b64_json.split(',').pop()};
 for(const k of Array.isArray(o)?Object.keys(o):['output','outputs','result','images','image','image_url','url','downloadUrl','fileUrl','files','data','base64']){
  const v=find(o[k],depth+1);if(v)return v
 }
}
async function result(id){
 check(media(id));check(key(),'На сервере не настроен ключ.',503);
 const doc=await get(base+'media/'+id,true);
 const state=String(doc.status||doc.data?.status||'').toLowerCase();
 if(['pending','queued','processing','running','in_progress','created','starting'].includes(state))return {pending:true};
 if(['failed','cancelled','canceled','error','expired'].includes(state))return {failed:true};
 const src=find(doc);
 check(src,'В ответе нет готовой иллюстрации. Вернитесь в «Мои книги».',422);
 const bytes=src.inline?Buffer.from(src.inline,'base64'):await get(trusted(src.url));
 const type=mime(bytes);
 check(type&&bytes.length<=max,'Получен неподходящий файл. Загрузите JPG, PNG или WebP.',422);
 return {bytes,type}
}
async function submit(input){
 const r=await fetch(base+'media',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key(),'Content-Type':'application/json'},
 body:JSON.stringify({model:'google/gemini-2.5-flash-image',async:true,input}),signal:AbortSignal.timeout(22000)});
 if(!r.ok)return {http:r.status};
 const x=await r.json();
 const id=[x.id,x.data?.id,x.task_id,x.generation_id,x.request_id].find(media);
 return {id}
}
async function balance(){
 const b=await get('https://polza.ai/api/v2/balance',true);
 const value=b.available??b.data?.available;
 check(value!=null&&Number.isFinite(+value),'Не удалось проверить доступность иллюстраций. Оплата пока закрыта.',503);
 return Math.max(0,Math.floor(+value*100+0.00001))
}
async function upload(data){
 const form=new FormData();
 form.append('file',new Blob([data],{type:'image/jpeg'}),'portrait.jpg');
 form.append('storagePolicy','TEMP_UPLOAD');
 const r=await fetch(base+'storage/upload',{method:'POST',headers:{Authorization:'Bearer '+key()},body:form,signal:AbortSignal.timeout(13000),redirect:'error'});
 check(r.ok,'Не удалось подготовить портрет. Оплата не начата.',503);
 const json=await r.json(),f=json.data||json;
 check(media(f.id)&&f.storagePolicy==='TEMP_UPLOAD'&&f.source==='USER_UPLOAD'&&f.fileType==='IMAGE','Портрет не принят. Оплата не начата.',503);
 trusted(f.url);return f.id
}
async function photoURL(id){
 check(media(id));
 const x=await get(base+'storage/files/'+id,true),f=x.data||x;
 check(f.id===id&&f.source==='USER_UPLOAD'&&f.storagePolicy==='TEMP_UPLOAD','Портрет недоступен.',422);
 return trusted(f.url)
}
module.exports={submit,result,find,mime,trusted,balance,upload,photoURL};
