const {randomUUID}=require('node:crypto');
const {api,check,media,owner,receipt,order,db,slot,job}=require('../lib/core');
const {result,list,previous}=require('../lib/polza');
const {faces}=require('../geometry');
module.exports=api(async(req,res,p)=>{
 const customer=p.action==='download';
 const a=customer?receipt(p.receipt):await owner(req);
 if(p.action==='previous'){
  const [files,history]=await Promise.allSettled([list(true,1),list(false,1)]);
  return res.json(previous(files.value||[],history.value||[]))
 }
 if(['files','history'].includes(p.action))return res.json({items:await list(p.action==='files',p.index||1)});
 let ref,entry,o;
 if(p.action==='find'){
  ref=p.ref
 }else{
  check(['download','restore','bind'].includes(p.action));
  o=await order(a,p.id);
  check(Number.isInteger(p.page)&&faces[o.book][p.page]);
  entry=await job(a,p.id,p.page);
  if(customer)check(o.phase==='ready'&&entry?.issued,'Эта иллюстрация ещё не выдана.',403);
  if(p.action==='bind'){
   check(['draft','paid'].includes(o.phase)&&p.confirm===true,'Привязка доступна только для открытой книги.',403);
   check(!entry?.provider_id||entry.provider_id===p.ref,'На эту страницу уже записан другой ID. Откройте его по журналу.',409);
   ref=p.ref
  }else ref=entry?.provider_id
 }
 check(media(ref),'Номер запроса не найден. Откройте историю Polza.ai и выберите рисунок.',409);
 const file=ref.startsWith('storage_')||ref.startsWith('file_');
 const data=await result(ref.replace(/^storage_/,''),file);
 if(data.pending)return res.status(202).json({pending:true});
 if(data.failed){
  if(entry&&!customer&&!entry.issued&&entry.provider_id===ref&&entry.state==='accepted')
   await db(a,slot(p.id,p.page)+'&state=eq.accepted','PATCH',{state:'failed'});
  return res.status(422).json({error:'Запрос завершился без рисунка. Проверьте историю Polza.ai. Повторный запуск заблокирован.'})
 }
 if(p.action==='bind'&&!entry){
  await db(a,'ost_jobs','POST',{order_id:o.id,book:o.book,page:p.page,attempt:randomUUID(),state:'complete',provider_id:ref})
 }else if(entry&&!customer&&!entry.issued&&entry.state!=='complete'){
  const mark=async()=>{
   const predicate=entry.provider_id?'&provider_id=eq.'+ref:'&provider_id=is.null';
   const changed=await db(a,slot(p.id,p.page)+'&attempt=eq.'+entry.attempt+predicate,'PATCH',{state:'complete',provider_id:ref});
   check(changed.length,'Состояние страницы изменилось. Обновите журнал.',409)
  };
  if(p.action==='bind')await mark();
  else try{await mark()}catch{res.setHeader('X-Ost-Sync','pending')}
 }
 if(p.action==='bind')return res.json({saved:true});
 res.setHeader('Content-Type',data.type);
 res.setHeader('Content-Disposition','inline; filename="ostuoruya.'+data.type.split('/')[1]+'"');
 // Don't base64-wrap large images in a JSON response.
 for(let i=0;i<data.bytes.length;i+=65536)res.write(data.bytes.subarray(i,i+65536));
 res.end()
});
