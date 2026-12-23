const {authorized,key,secure}=require('../lib/store');
const pay=require('../lib/yookassa'),ai=require('../lib/polza');
const {unit,salesEnabled}=require('../lib/production');
let memo;
module.exports=async function(req,res){
 secure(res);
 const merchant=pay.configured(),polzaConfigured=!!key();
 if(!memo||memo.until<=Date.now()){
  const [database,shop,funds]=await Promise.all([authorized(),pay.enabled().catch(()=>false),salesEnabled()&&merchant&&polzaConfigured?ai.balance().catch(()=>0):0]);
  const offer=[9,9,9,28,10].map((n,b)=>!!(salesEnabled()&&b!==3&&database&&shop&&funds>=unit()*n));
  memo={until:Date.now()+45000,report:{version:'4.1-preview',salesEnabled:salesEnabled(),database,polzaConfigured,merchant,shop,offer,ok:database&&polzaConfigured,checkout:offer.some(Boolean)}}
 }
 res.json(memo.report)
};
