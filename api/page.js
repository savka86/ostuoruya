const {api,check,mine,pages}=require('../lib/store');
const {cropResult}=require('../lib/production');
const ai=require('../lib/polza');
module.exports=api(async(req,res,p)=>{
 const s=await mine(p);
 check(s.phase==='ready'&&s.paid_at&&Number.isInteger(p.page),'Книга ещё собирается.',409);
 const job=(await pages(s.id)).find(j=>j.page===p.page);
 check(job?.state==='done'&&job.request_id,'Рисунок не найден.',404);
 const x=await ai.result(job.request_id);
 check(x.bytes,'Иллюстрация временно недоступна.',503);
 const face=await cropResult(s.book,job.page,x.bytes);
 res.setHeader('Content-Type','image/jpeg');res.end(face)
});
