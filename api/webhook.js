const {secure,query,route}=require('../lib/store');
const {confirm}=require('../lib/production');
const pay=require('../lib/yookassa');
module.exports=async function(req,res){
 secure(res);
 if(req.method!=='POST')return res.status(405).end();
 const {event,object}=req.body||{};
 if(!['payment.succeeded','payment.canceled','refund.succeeded'].includes(event))return res.status(200).end();
 const id=event==='refund.succeeded'?object?.payment_id:object?.id;
 if(!pay.isId(id))return res.status(400).end();
 try{
  // Never rely on event fields for the amount, shop, order or payment status.
  const [s]=await query('ost_sales?payment_id=eq.'+id);
  if(s?.phase==='waiting')await confirm(s,true);
  else if(s&&event==='refund.succeeded'&&pay.phase(s,await pay.payment(id))==='refunded'){
   await query(route(s.id),'PATCH',{phase:'refunded',file_id:null,lease:null})
  }
  res.status(200).end()
 }catch{res.status(503).end()}
};
