const {uuid,equal,secure,sale}=require('../lib/store');
const {refresh}=require('../lib/production');
module.exports=async function(req,res){
 secure(res);
 const {id,ticket}=req.body||{};
 if(req.method!=='POST'||!uuid(id)||!uuid(ticket))return res.status(403).end();
 try{
  const s=await sale(id);
  if(!s||!equal(s.ticket,ticket))return res.status(403).end();
  if(['waiting','running'].includes(s.phase))await refresh(s);
  res.status(204).end()
 }catch{res.status(503).end()}
};
