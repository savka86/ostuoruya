const {api,check,hash,uuid,db,receipt,owner,order}=require('../lib/core');
const fields='id,book,phase,created_at,price_rub';
module.exports=api(async(req,res,p)=>{
 const a=['request','mine'].includes(p.action)?receipt(p.receipt):await owner(req);
 if(p.action==='list'){
  const offset=Number.isSafeInteger(p.offset)&&p.offset>0?p.offset:0;
  return res.json({orders:await db(a,'ost_orders?select='+fields+'&order=created_at.desc&limit=50&offset='+offset)})
 }
 check(uuid(p.id));
 if(['request','draft'].includes(p.action)){
  const priv=p.action==='draft';
  check(Number.isInteger(p.book)&&p.book>=0&&p.book<=4);
  const rec={id:p.id,book:p.book,phase:priv?'draft':'waiting',receipt_hash:priv?null:hash(p.receipt)};
  try{await db(a,'ost_orders?select='+fields,'POST',rec)}catch(e){if(e.http!==409)throw e}
 }
 let o=await order(a,p.id);
 if(p.action==='paid'){
  check(o.phase==='waiting'&&p.confirm===true,'Нельзя подтвердить этот заказ.',409);
  const [changed]=await db(a,'ost_orders?id=eq.'+p.id+'&phase=eq.waiting&select='+fields,'PATCH',{phase:'paid'});
  check(changed,'Обновите список заказов.',409);
  o=changed
 }
 if(p.action==='issue'){
  check(o.phase==='paid'&&p.confirm===true&&Array.isArray(p.pages)&&p.pages.length>0&&p.pages.length<30&&p.pages.every(Number.isInteger),'Сначала подтвердите оплату и выберите рисунки.');
  await db(a,'rpc/ost_issue','POST',{p_order:p.id,p_pages:p.pages});
  o=await order(a,p.id)
 }
 const cols=a['x-book-receipt']?'page,issued':'page,attempt,state,provider_id,issued,created_at';
 res.json({order:o,jobs:await db(a,'ost_jobs?order_id=eq.'+p.id+'&select='+cols+'&order=page.asc')})
});
