const {db,secure}=require('../lib/core');
const {hash,key,credential}=require('../lib/auth');
module.exports=async function(req,res){
 secure(res);
 let database=false;
 try{database=(await db({},'ost_studio?select=id')).length===0}catch{}
 const polzaConfigured=!!key();
 res.status(database?200:503).json({version:'3.3',ok:database&&polzaConfigured,database,polzaConfigured,shopId:!!process.env.YOOKASSA_SHOP_ID,checkoutKey:!!process.env.YOOKASSA_SECRET_KEY,serverFingerprint:polzaConfigured?hash(credential()):null})
};
