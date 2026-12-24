'use strict';
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,createCipheriv,createDecipheriv,createHmac,timingSafeEqual}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const fields=new Set(['phase','payment','paid','until','payload','pdf','next','fault','attempts','fiscal','fiscalId','fiscalURL','taxMail','bookMail','redirect','proof','fingerprint','link','consent','expires','bucket','revision','providerId']);
function ledger(dir,key) {
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('private data key required');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const db=new DatabaseSync(path.join(dir,'orders.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS settings(key_id TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS challenges(
    id TEXT PRIMARY KEY,recipient TEXT NOT NULL,source TEXT NOT NULL,created INTEGER NOT NULL,
    answer TEXT,attempts INTEGER NOT NULL DEFAULT 0,revision TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS codes_by_age ON challenges(created);
  CREATE TABLE IF NOT EXISTS orders(
    id TEXT PRIMARY KEY, book INTEGER NOT NULL CHECK(book IN (0,1,2,4)), amount INTEGER NOT NULL DEFAULT 50000 CHECK(amount=50000),
    phase TEXT NOT NULL, created INTEGER NOT NULL, paid INTEGER, until INTEGER, expires INTEGER NOT NULL,
    proof TEXT, fingerprint TEXT, link TEXT, consent INTEGER, revision TEXT,
    payload BLOB, pdf BLOB, redirect BLOB, bucket TEXT,
    payment TEXT UNIQUE, next INTEGER NOT NULL, attempts INTEGER DEFAULT 0, fault TEXT,
    fiscal TEXT NOT NULL DEFAULT 'none', fiscalId TEXT UNIQUE, fiscalURL BLOB, providerId TEXT,
    taxMail TEXT NOT NULL DEFAULT 'none', bookMail TEXT NOT NULL DEFAULT 'none'
  ) STRICT;
  CREATE INDEX IF NOT EXISTS due ON orders(next);
  CREATE INDEX IF NOT EXISTS incoming ON orders(bucket,created);
  CREATE INDEX IF NOT EXISTS retention ON orders(expires);`);
 const digest=value=>createHmac('sha256',key).update(value).digest('hex');
 const mark=digest('ostuoruya-ledger-v5');
 const old=db.prepare('SELECT key_id FROM settings').get();
 if(!old)db.prepare('INSERT INTO settings VALUES (?)').run(mark);
 else if(old.key_id!==mark){db.close();throw Error('Incorrect storage key')}
 function seal(id,field,bytes){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(id+':'+field));
  const result=Buffer.concat([c.update(bytes),c.final()]);
  return Buffer.concat([iv,c.getAuthTag(),result])
 }
 function unseal(id,field,bytes){
  const c=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  c.setAAD(Buffer.from(id+':'+field));c.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([c.update(bytes.subarray(28)),c.final()])
 }
 const get=id=>db.prepare('SELECT id,book,amount,phase,created,paid,until,expires,proof,fingerprint,link,consent,revision,payment,next,attempts,fault,fiscal,fiscalId,fiscalURL,taxMail,bookMail,redirect FROM orders WHERE id=?').get(id);
 function read(id,field){
  if(!['payload','pdf','redirect','fiscalURL'].includes(field))throw Error('unknown field');
  const b=db.prepare('SELECT '+field+' AS b FROM orders WHERE id=?').get(id)?.b;
  return b?unseal(id,field,b):null
 }
 function update(id,values){
  const names=Object.keys(values);
  if(!names.every(n=>fields.has(n)))throw Error('unknown field');
  const query='UPDATE orders SET '+names.map(n=>n+'=?').join(',')+' WHERE id=?';
  db.prepare(query).run(...Object.values(values),id);
  return get(id)
 }
 function insert({id,book,proof,fingerprint,payload,link,bucket,created,revision}){
  db.prepare(`INSERT INTO orders (id,book,proof,fingerprint,payload,link,bucket,created,consent,revision,phase,next,expires)
   VALUES (?,?,?,?,?,?,?,?,?,?,'opening',?,?)`).run(id,book,proof,fingerprint,seal(id,'payload',JSON.stringify(payload)),link,bucket,created,created,revision,created,created+86400000);
  return get(id)
 }
 function challenge(id,email,source,now,answer,revision){
  const n=db.prepare(`SELECT count(*) AS n FROM challenges WHERE created>? AND
    (recipient=? OR source=?)`).get(now-3600000,email,source).n;
  const recent=db.prepare('SELECT 1 FROM challenges WHERE recipient=? AND created>?').get(email,now-60000);
  if(n>=8||recent)return false;
  db.prepare('UPDATE challenges SET answer=NULL WHERE recipient=?').run(email);
  db.prepare('INSERT INTO challenges(id,recipient,source,created,answer,revision) VALUES(?,?,?,?,?,?)').run(id,email,source,now,answer,revision);
  return true
 }
 function confirm(id,email,code,now,version){
  const row=db.prepare('SELECT * FROM challenges WHERE id=?').get(id);
  if(!row||row.revision!==version||row.recipient!==email||row.created<=now-600000||!row.answer||row.attempts>=5)return false;
  const ok=match(row.answer,'confirm:'+id+':'+code);
  db.prepare('UPDATE challenges SET attempts=attempts+1,answer=? WHERE id=?').run(ok?null:row.answer,id);
  return ok
 }
 function prune(now){
  db.prepare('UPDATE challenges SET answer=NULL WHERE created<=? AND answer IS NOT NULL').run(now-600000);
  db.prepare('DELETE FROM challenges WHERE created<=?').run(now-3600000);
  // Downloads are independently checked against the deadline, even between sweeps.
  // Do not lose the minimal reconciliation reference for an unsettled payment.
  db.prepare(`UPDATE orders SET fault='reconcile-payment' WHERE expires<=? AND paid IS NULL
    AND phase IN ('waiting','opening','review') AND payment IS NOT NULL`).run(now);
  const exp=db.prepare(`UPDATE orders SET phase=CASE WHEN phase IN ('refunded','void') THEN phase ELSE 'expired' END,
   payload=NULL,pdf=NULL,redirect=NULL,proof=NULL,link=NULL,bucket=NULL,fingerprint=NULL,fiscalURL=NULL,next=0
   WHERE expires<=? AND (proof IS NOT NULL OR payload IS NOT NULL)`).run(now);
  db.prepare('UPDATE orders SET bucket=NULL WHERE bucket IS NOT NULL AND created<?').run(now-86400000);
  db.prepare('DELETE FROM orders WHERE (paid IS NULL AND expires<=? AND (fault IS NULL OR payment IS NULL OR created<=?)) OR created<?').run(now,now-7*86400000,now-1095*86400000);
  if(exp.changes)db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
 }
 function match(hash,value){
  return typeof hash==='string'&&hash.length===64&&timingSafeEqual(Buffer.from(hash),Buffer.from(digest(value)))
 }
 return {get,update,insert,challenge,confirm,prune,read,seal,digest,match,
   close:()=>db.close(),
   byPayment:n=>db.prepare('SELECT id FROM orders WHERE payment=?').get(n)?.id,
   count:(bucket,since)=>db.prepare('SELECT COUNT(*) AS n FROM orders WHERE bucket=? AND created>?').get(bucket,since).n,
   due:now=>db.prepare('SELECT id FROM orders WHERE next>0 AND next<=? ORDER BY next LIMIT 16').all(now).map(r=>r.id),
   issues:()=>db.prepare(`SELECT id,phase,created,paid,fiscal,providerId,taxMail,bookMail,fault FROM orders WHERE fault IS NOT NULL OR fiscal IN ('review','adjust','sending') OR phase='review' ORDER BY created`).all()
 }
}
module.exports={ledger};
