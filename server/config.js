'use strict';
const path=require('node:path');
const {emailOK}=require('./policy');
function config(e){
 if(e.VERCEL||e.AWS_LAMBDA_FUNCTION_NAME)throw Error('Use a dedicated host in Russia');
 const origin=e.PUBLIC_ORIGIN;
 if(!/^https:\/\/[a-z0-9.-]+$/.test(origin)||new URL(origin).origin!==origin||/\.(vercel\.app|github\.io)$/.test(origin))throw Error('Public HTTPS origin required');
 if(e.STORAGE_REGION!=='RU'||e.RU_HOST_CHECKED!=='yes'||!/^([a-f0-9]{64})$/.test(e.STORAGE_KEY||'')||/^([a-f0-9])\1+$/.test(e.STORAGE_KEY))throw Error('Verify host, private volume, backup location and storage key');
 const dir=e.DATA_DIR||'/var/lib/ostuoruya';
 if(!path.isAbsolute(dir)||path.resolve(dir).startsWith(path.resolve(__dirname,'..')))throw Error('Private directory outside web root required');
 const c={origin,dir,key:Buffer.from(e.STORAGE_KEY,'hex'),mailKey:e.RUSENDER_TOKEN,from:e.MAIL_FROM,contact:e.SUPPORT_EMAIL,
  inn:e.SELLER_INN,shop:e.YOOKASSA_SHOP_ID,shopKey:e.YOOKASSA_SECRET_KEY,
  npdKey:e.MONETA_NPD_KEY,npdSecret:e.MONETA_NPD_SECRET,storage:e.STORAGE_OPERATOR,providers:e.PROCESSORS,
  publish:e.LEGAL_APPROVED==='yes',accept:e.SALES_ENABLED==='yes'};
 if(c.publish||c.accept){
  const valid=s=>typeof s==='string'&&s.trim().length>4&&s.length<1500&&!/[<>\r\n]/.test(s);
  if(!c.publish||!valid(e.SELLER_NAME)||!valid(e.SELLER_ADDRESS)||!valid(c.storage)||!valid(c.providers)||
    !emailOK(c.contact)||!/^\d{12}$/.test(c.inn||'')||e.PRIVACY_READY!=='yes'||e.NPD_CONFIRMED!=='yes')throw Error('Confirm seller and legal settings');
  c.seller=e.SELLER_NAME+' · НПД · ИНН '+c.inn+' · '+e.SELLER_ADDRESS+' · '+c.contact;
 }
 if(c.accept&&(!/^\d{1,20}$/.test(c.shop||'')||!c.shopKey||c.shopKey.startsWith('test_')||!emailOK(c.from)||!c.mailKey||
    !c.npdKey||!c.npdSecret||e.NPD_CONTRACT_CONFIRMED!=='yes'||e.MAIL_APPROVED!=='yes'))throw Error('No approved payment, receipt or mail configuration');
 return c
}
module.exports={config};
