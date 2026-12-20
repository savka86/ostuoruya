'use strict';
const {origin,check,fail}=require('./store');
const shop=()=>process.env.YOOKASSA_SHOP_ID?.trim();
const secret=()=>process.env.YOOKASSA_SECRET_KEY?.trim();
const configured=()=>/^\d{1,20}$/.test(shop()||'')&&!!secret()&&!secret().startsWith('test_');
const isId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(x);
async function yoo(path,orderId,body){
 check(configured(),'Оплата ещё не подключена.',503);
 let r;
 try{
  r=await fetch('https://api.yookassa.ru/v3/'+path,{
   method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(shop()+':'+secret()).toString('base64'),
   ...(body?{'Idempotence-Key':orderId,'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(8500),cache:'no-store'
  });
  if(r.ok)return await r.json()
 }catch{}
 fail(503,'ЮKassa сейчас не подтверждает операцию. Проверьте этот заказ позже, повторно платить не нужно.')
}
async function enabled(){
 if(!configured())return false;
 const a=await yoo('me');
 return a.status==='enabled'&&String(a.account_id)===shop()&&a.test===false&&(!a.currency||a.currency==='RUB')
}
function create(s){
 return yoo('payments',s.id,{amount:{value:'500.00',currency:'RUB'},capture:true,
  confirmation:{type:'redirect',return_url:origin+'/?order='+s.id+'#order'},
  description:'Остуоруйа · персональная книга в PDF · '+s.id,
  metadata:{order_id:s.id,book:String(s.book),product:'ost_book_v4'}})
}
function payment(id){check(isId(id));return yoo('payments/'+id)}
function matches(s,p){
 return !!(p&&isId(p.id)&&(!s.payment_id||p.id===s.payment_id)&&p.test===false&&String(p.recipient?.account_id)===shop()
  &&p.metadata?.order_id===s.id&&p.metadata?.book===String(s.book)&&p.metadata?.product==='ost_book_v4'
  &&s.amount===50000&&p.amount?.currency==='RUB'&&p.amount?.value==='500.00')
}
function phase(s,p){
 if(!matches(s,p))return 'review';
 if(p.status==='canceled')return 'void';
 if(p.refunded_amount&&Number(p.refunded_amount.value)>0)return 'refunded';
 if(p.status==='succeeded'&&p.paid===true)return 'running';
 return ['pending','waiting_for_capture'].includes(p.status)?'waiting':'review'
}
function url(p){
 let u;try{u=new URL(p.confirmation?.confirmation_url)}catch{return null}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(yoomoney\.ru|yookassa\.ru)$/.test(u.hostname))return null;
 return u.href
}
module.exports={isId,configured,enabled,create,payment,matches,phase,url};
