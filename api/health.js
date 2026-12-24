// Vercel hosts a preview only. Never read credentials or call a provider here.
module.exports=(_req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.json({version:'5.0',books:[0,1,2,4],price:500,mode:'preview',checkout:false,photos:false})
};
