const {api,check,key,hash,db,setCookie,session}=require('../lib/core');
module.exports=api(async(req,res,p)=>{
 if(p.action==='logout'){setCookie(res);return res.json({owner:false})}
 if(p.action==='session'){
  const a=session(req);
  return res.json({owner:!!a&&(await db(a,'ost_studio?select=id')).some(x=>x.id===true)})
 }
 check(p.action==='login'&&typeof p.code==='string'&&/^[a-f0-9]{48}$/.test(p.code),'Выберите личный файл мастерской.');
 check(key(),'На сервере не настроен ключ Polza.ai.',503);
 const proof=hash('ostuoruya-v3:'+p.code);
 const rows=await db({'x-studio-proof':proof},'ost_studio?select=id');
 check(rows.some(x=>x.id===true),'Файл доступа не подошёл.',401);
 setCookie(res,proof);
 res.json({owner:true})
});
