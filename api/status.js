const {api,mine}=require('../lib/store');
const {refresh,summary}=require('../lib/production');
module.exports=api(async(req,res,p)=>{
 const row=await mine(p);
 res.json(await summary(await refresh(row,p.resume===true)))
});
