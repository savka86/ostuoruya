'use strict';
const {config}=require('./config');
const {ledger}=require('./ledger');
const {engine}=require('./engine');
const {web}=require('./http');
const {yookassa,fiscal,mailer}=require('./providers');
process.umask(0o077);
const cfg=config(process.env);
const db=ledger(cfg.dir,cfg.key);
if(process.argv.includes('--issues')){
 console.table(db.issues());db.close();process.exit(0)
}
const service=engine({db,cfg,pay:yookassa(cfg),issue:fiscal(cfg),mail:mailer(cfg)});
let running=false;
async function sweep(){
 if(running)return;running=true;
 try{await service.tick()}catch{console.error('Order processing needs attention')}
 finally{running=false}
}
const server=web({cfg,service});
server.listen(8080,process.env.BIND_ADDRESS||'127.0.0.1',()=>console.log('Остуоруйа · 8080'));
sweep();const timer=setInterval(sweep,4000);
const warn=setInterval(()=>{if(db.issues().length)console.error('Review orders: node server/main.js --issues')},60000);
process.on('SIGTERM',()=>{
 clearInterval(timer);clearInterval(warn);server.close(()=>{if(!running)db.close()})
});
