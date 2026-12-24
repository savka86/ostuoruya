'use strict';
const {allowed,ids}=require('../layout');
const revision='2026-12-24.1';
const emailOK=s=>typeof s==='string'&&s.length<=160&&/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(s);
const validId=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
function ensure(v,status=400,message='Проверьте данные заказа.'){
 if(!v)throw Object.assign(Error(message),{http:status})
}
function ticket(p){
 ensure(validId(p.id)&&typeof p.receipt==='string'&&/^[a-f0-9]{64}$/.test(p.receipt),403,'Нет доступа к заказу.')
}
function validate(p){
 ticket(p);
 ensure(allowed(p.book)&&Object.keys(p).every(k=>['id','receipt','name','to','obj','book','email','offer','consent','version','challengeId','passcode'].includes(k)));
 ensure(p.offer===true&&p.consent===true&&p.version===revision,400,'Условия изменились. Обновите страницу и прочтите документы.');
 ensure(emailOK(p.email),400,'Проверьте адрес электронной почты.');
 const valid=(n,len)=>typeof n==='string'&&n===n.trim()&&n.length<=len&&/^[\p{L}]+(?:[- ][\p{L}]+)*$/u.test(n);
 ensure(valid(p.name,28)&&[p.to,p.obj].every(n=>n===''||valid(n,34)),400,'В имени и окончаниях допустимы буквы, дефис и пробел.');
 return {name:p.name,book:p.book,to:p.to,obj:p.obj,email:p.email}
}
const publicInfo=(ready,seller,orders)=>({version:'5.0',books:ids,price:500,photos:false,
 mode:ready?'shop':'preview',checkout:ready,orders:!!orders,documents:revision,seller:seller||null});
module.exports={validId,emailOK,ensure,validate,ticket,revision,publicInfo};
