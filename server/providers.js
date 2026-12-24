'use strict';
// No cookies, buyer keys or taxpayer portal passwords belong here.
const {createHash}=require('node:crypto');
const {ensure,emailOK}=require('./policy');
const payId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(id);
const api='https://api.yookassa.ru/v3/';
const product='ost_book_v5';
const docLink=(inn,id)=>'https://lknpd.nalog.ru/api/v1/receipt/'+inn+'/'+id+'/print';
const validTaxId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{5,64}$/.test(id);
async function request(fetch,url,options){
 const r=await fetch(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(11500)});
 if(!r.ok)throw Error('provider '+r.status);
 return r.json()
}
function yookassa(cfg,fetch=global.fetch){
 const auth='Basic '+Buffer.from(cfg.shop+':'+cfg.shopKey).toString('base64');
 const call=(path,paymentKey,body)=>request(fetch,api+path,{method:body?'POST':'GET',
  headers:{Authorization:auth,...body&&{'Content-Type':'application/json','Idempotence-Key':paymentKey}},
  body:body?JSON.stringify(body):undefined});
 return {
  async verify(){
   const shop=await call('me');
   return shop.test===false&&shop.status==='enabled'&&String(shop.account_id)===cfg.shop&&(!shop.currency||shop.currency==='RUB')
  },
  create(s){
   return call('payments',s.id,{amount:{value:'500.00',currency:'RUB'},capture:true,
    confirmation:{type:'redirect',return_url:cfg.origin+'/?order='+s.id+'#order'},
    description:'Остуоруйа · персональная PDF-книга · '+s.id,
    metadata:{order_id:s.id,book:String(s.book),product}})
  },
  lookup(id){ensure(payId(id));return call('payments/'+id)}
 }
}
function inspect(p,s,shop){
 if(!p||!payId(p.id)||s.payment&&s.payment!==p.id||p.test!==false||String(p.recipient?.account_id)!==shop||
 p.metadata?.order_id!==s.id||p.metadata?.product!==product||p.metadata?.book!==String(s.book)||
 s.amount!==50000||p.amount?.currency!=='RUB'||p.amount?.value!=='500.00')return 'review';
 if(p.refunded_amount&&p.refunded_amount.value!=='0.00')return p.refunded_amount.value==='500.00'?'refunded':'review';
 if(p.status==='canceled')return 'void';
 if(p.status==='succeeded'&&p.paid===true)return 'paid';
 return ['pending','waiting_for_capture'].includes(p.status)?'waiting':'review'
}
function url(p){
 let u;try{u=new URL(p.confirmation?.confirmation_url)}catch{return null}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(yoomoney\.ru|yookassa\.ru)$/.test(u.hostname))return null;
 return u.href
}
// Optional MonetaNPD adapter. A marketplace contract explicitly covering this
// seller and their incoming payments is required before this can be enabled.
function fiscal(cfg,fetch=global.fetch){
 return async s=>{
  ensure(s.amount===50000&&s.paid&&s.payment&&s.fiscal==='sending');
  const data={key:cfg.npdKey,amount:'500.00',desc:'Создание персональной электронной книги в формате PDF',quantity:'1',inn:cfg.inn,sync:'1'};
  // Signature as required by the provider for /npdapi/registerincome.
  data.signature=createHash('md5').update(data.amount+data.desc+data.inn+cfg.npdSecret,'utf8').digest('hex');
  const result=await request(fetch,'https://my.payanyway.ru/npdapi/registerincome',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(data).toString()});
  const providerId=/^\d{1,11}$/.test(String(result.requestId))?String(result.requestId):null;
  const item=result.result?.Body?.GetMessageResponse?.Message?.PostIncomeResponse;
  const id=result.aisReceiptId||item?.ReceiptId;
  const link=result.aisReceiptLink||item?.Link;
  if(!validTaxId(id)||link!==docLink(cfg.inn,id))return {providerId};
  return {id,link,providerId}
 }
}
function mailer(cfg,fetch=global.fetch){
 return async({id,type,email,url,code})=>{
  ensure(emailOK(email));
  const tax=type==='tax';
  const challenge=type==='code';
  const subject=challenge?'Подтвердите почту · Остуоруйа':tax?'Чек за книгу · Остуоруйа':'Ваша книга готова · Остуоруйа';
  const msg=tax?'Оплата 500 ₽. Сохраните чек из «Мой налог».':'PDF готов. Скачайте его в течение семи дней с момента готовности. Не пересылайте личную ссылку.';
  const link=tax?'Открыть чек НПД':'Скачать книгу';
  const allowed=challenge?/^[0-9]{6}$/.test(code):tax?/^https:\/\/lknpd\.nalog\.ru\/api\/v1\/receipt\/\d{12}\/[a-zA-Z0-9_-]+\/print$/.test(url):
      url.startsWith(cfg.origin+'/#book='+id+'.')&&/^[a-f0-9]{64}$/.test(url.split('.').at(-1));
  ensure(allowed);
  const html=challenge?'<p>Ваш код для заказа книги в «Остуоруйа»</p><p><strong>'+code+'</strong></p><p>Введите его на сайте в течение 10 минут. Никому не сообщайте код. Если вы ничего не заказывали, проигнорируйте это письмо.</p>':'<p>'+msg+'</p><p><a href="'+url+'">'+link+'</a></p><p>Заказ '+id+'</p><p>Помощь по заказу — '+cfg.contact+'</p>';
  const result=await request(fetch,'https://api.rusender.ru/api/v1/public/emails',{
   method:'POST',headers:{Authorization:'Bearer '+cfg.mailKey,'Content-Type':'application/json','Idempotency-Key':'ost-'+type+'-'+id},
   body:JSON.stringify({data:{from:{email:cfg.from,name:'Остуоруйа'},to:{email},subject,html}})});
  const d=result.data;
  if(!d?.id||!['queued','sending','sent','delivered'].includes(d.status)||!d.recipients?.some(r=>r.email===email&&['queued','sending','sent','delivered'].includes(r.status)))throw Error('mail not accepted');
  return d.id
 }
}
module.exports={yookassa,inspect,payId,url,fiscal,mailer,validTaxId,docLink};
