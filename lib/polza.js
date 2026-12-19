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
  check(total<=limit,'Размер ответа превышает допустимый. Сохраните файл вручную.',413);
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
   if(!transient(r.status))fail(404,'Рисунок недоступен по этому ID. Проверьте раздел «Мои файлы Polza.ai» или выберите сохранённый файл.');
  }catch(e){if(e.http)throw e}
  if(i===2||Date.now()+700>=deadline)break;
  await pause(300*(i+1))
 }
 fail(503,'Polza.ai временно не отдаёт результат. Повторите получение по ID или выберите файл. Новый рисунок не заказывался.')
}
function trusted(address){
 let u;try{u=new URL(address)}catch{fail(422,'У результата нет корректной ссылки.')}
 check(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
  (['s3.polza.ai','cdn.polza.ai','files.polza.ai','storage.polza.ai'].includes(u.hostname)||
  u.hostname==='polza.ai'&&/^\/(f|files|storage)\//.test(u.pathname)),
  'Скачайте рисунок в кабинете Polza.ai и выберите сохранённый файл.',422);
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
async function result(id,file=false){
 check(media(id));check(key(),'На сервере не настроен ключ.',503);
 // Fetch fresh output metadata each time, never an old signed URL saved in a browser.
 let doc;
 if(file){
  // In some accounts the signed link in the listing works even if the detail endpoint times out.
  let error;
  try{doc=await get(base+'storage/files/'+id,true)}catch(e){error=e}
  if(!find(doc)){
   const items=await list(true,1,true);
   const item=items.find(v=>v.id===id);
   if(!item&&error)throw error;
   if(item)doc=item
  }
  check(doc&&![doc.source,doc.data?.source].includes('USER_UPLOAD'),'Выбран исходный файл. Выберите готовый рисунок.',422)
 }else doc=await get(base+'media/'+id,true);
 const state=String(doc.status||doc.data?.status||'').toLowerCase();
 if(['pending','queued','processing','running','in_progress','created','starting'].includes(state))return {pending:true};
 if(['failed','cancelled','canceled','error','expired'].includes(state))return {failed:true};
 const src=find(doc);
 check(src,'В ответе нет готовой иллюстрации. Откройте «Мои файлы Polza.ai» или загрузите её вручную.',422);
 const bytes=src.inline?Buffer.from(src.inline,'base64'):await get(trusted(src.url));
 const type=mime(bytes);
 check(type&&bytes.length<=max,'Получен неподходящий файл. Загрузите JPG, PNG или WebP.',422);
 return {bytes,type}
}
function storageName(x){
 const explicit=x.filename||x.fileName||x.name;
 if(explicit)return String(explicit).slice(0,128);
 try{return decodeURIComponent(new URL(x.url).pathname.split('/').pop()).slice(0,128)}catch{return ''}
}
// A one-way file-name fingerprint locates the owner's earlier paid cover.
// Never put the original, its URL or its file ID in the public repository.
function isPreviousCover(x){
 const names=[storageName(x),storageName({url:x.url}),x.id].filter(Boolean).map(s=>s.toLowerCase().replace(/\.(jpe?g|png|webp)$/i,''));
 return names.some(n=>n&&hash(n).startsWith('6d7df1d6f95e5a2646096ae2d701'))
}
async function list(file,page,raw=false){
 check(Number.isInteger(page)&&page>=1&&page<=1000);
 const route=file?'storage/files?fileType=IMAGE&source=AI_GENERATION&sortBy=createdAt':'history/generations?requestType=image';
 const doc=await get(base+route+'&limit=30&sortOrder=desc&page='+page,true);
 const rows=[doc.items,doc.data?.items,doc.data,doc.files,doc.data?.files,doc].find(Array.isArray);
 check(rows,'Список недоступен. Укажите ID или выберите сохранённый файл.',503);
 const records=rows.filter(x=>media(x?.id)&&x.source!=='USER_UPLOAD');
 if(raw)return records;
 return records.map(x=>({id:x.id,at:x.createdAt??x.created_at??x.created,
  status:String(x.status||x.source||'').slice(0,32),title:String(x.model||storageName(x)||x.mimeType||'').slice(0,110),previous:file&&isPreviousCover(x)}))
}
async function submit(input){
 const r=await fetch(base+'media',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key(),'Content-Type':'application/json'},
 body:JSON.stringify({model:'google/gemini-2.5-flash-image',async:true,input}),signal:AbortSignal.timeout(22000)});
 if(!r.ok)return {http:r.status};
 const x=await r.json();
 const id=[x.id,x.data?.id,x.task_id,x.generation_id,x.request_id].find(media);
 return {id}
}
function previous(files,history){
 const match=files.find(v=>v.previous);
 const only=files.length===1&&['AI_GENERATION','GENERATION'].includes(files[0].status)?files[0]:null;
 if(match||only){
  const item=match||only;
  return {ref:item.id.startsWith('file_')?item.id:'storage_'+item.id,exact:!!match}
 }
 const done=history.filter(v=>v.status==='completed'&&v.title.includes('gemini-2.5-flash-image'));
 return done.length===1?{ref:done[0].id,exact:false}:{ref:null}
}
module.exports={submit,result,list,find,mime,trusted,previous};
