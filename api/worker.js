// This deployment is a static preview. Accept no customer input here.
module.exports=(_req,res)=>{res.setHeader('Cache-Control','no-store');res.status(410).end()};
