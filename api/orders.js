const {api,hash}=require('../lib/store');
const {open,summary}=require('../lib/production');
module.exports=api(async(req,res,p)=>{
 const source=String(req.headers['x-vercel-forwarded-for']||req.headers['x-real-ip']||req.headers['x-forwarded-for']||'local').split(',')[0];
 const bucket=hash('checkout:'+new Date().toISOString().slice(0,10)+':'+source);
 res.json(await summary(await open(p,bucket)))
});
