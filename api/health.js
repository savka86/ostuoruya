const {db,key,secure}=require('../lib/core');
module.exports=async function(req,res){
 secure(res);
 let database=false;
 try{database=(await db({},'ost_studio?select=id')).length===0}catch{}
 const polzaConfigured=!!key();
 res.status(database?200:503).json({version:'3.2.1',ok:database&&polzaConfigured,database,polzaConfigured,generationEnabled:database&&polzaConfigured,ownerRequired:true})
};
