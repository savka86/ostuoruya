// Explicit production smoke test. GET only. Never log account details, file names, URLs, IDs or content.
const {list,result,previous}=require('../lib/polza');
const fs=require('node:fs');
async function check(){
 if(process.env.VERCEL_ENV!=='production'||!process.env.POLZA_API_KEY)return;
 const [history,storage]=await Promise.allSettled([list(false,1),list(true,1)]);
 const report={history:history.status==='fulfilled',storage:storage.status==='fulfilled',read:'unverified'};
 const {ref}=previous(storage.value||[],history.value||[]);
 if(ref){
  try{
   const {type,bytes}=await result(ref.replace(/^storage_/,''),/^(storage_|file_)/.test(ref));
   if(type&&bytes?.length)report.read='ok'
  }catch{report.read='unavailable'}
 }
 fs.writeFileSync('dist/check-read.json',JSON.stringify(report))
}
check().catch(()=>{process.exitCode=1});
