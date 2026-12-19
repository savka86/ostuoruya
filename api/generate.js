const {api,check,key,owner,order,db,uuid,job,slot}=require('../lib/core');
const {submit}=require('../lib/polza');
const {faces,layout}=require('../geometry');
function jpeg(v){return typeof v==='string'&&v.length>800&&v.length<2800000&&v.startsWith('data:image/jpeg;base64,/9j/')&&/^[\w+/]+={0,2}$/.test(v.slice(23))}
function request(p,o){
 const [x,y]=faces[o.book][p.page], frame=layout(o.book,p.page);
 const left=Math.round(100*(frame.x+x*frame.scale)/frame.w),top=Math.round(100*(frame.y+y*frame.scale)/frame.h);
 const prompt=[
  'This is a precise identity edit for a children’s storybook. Output one full illustration using the exact framing of IMAGE 1.',
  'IMAGE 1 is the entire original page. Find only the main child whose face is centered at '+left+'% from the left and '+top+'% from the top of this canvas.',
  'IMAGE 2 is the only identity reference. Completely replace the facial identity of that child with a faithful illustrated likeness of the same child in IMAGE 2. Do not retain or average the old character’s identity.',
  'Match the reference’s actual age, distinctive face contour, forehead, temples, eye shape, spacing and lids, iris color, eyebrows, nose bridge and tip, mouth shape, lips, cheek fullness, chin, skin tone and natural asymmetries. Avoid generic doll features and beautification.',
  'Use the exact original head size, silhouette, angle, gaze, lighting, expression and painterly style. Keep all other pixels aligned: no cropping or zooming. Keep hair, hat, ears, costume, hands, other people, text, borders, background and any margin unchanged.',
  'Redraw the face as part of the existing illustration. Never paste the photograph, add a second face, portrait panel, watermark or label.'
 ].join(' ');
 return {prompt,aspect_ratio:frame.aspect,output_format:'jpeg',images:[p.scene,p.portrait].map(data=>({type:'base64',data}))}
}
module.exports=api(async(req,res,p)=>{
 const a=await owner(req);
 check(key()&&p.confirm===true&&p.consent===true&&uuid(p.attempt),'Подтвердите отправку и оплату одного рисунка.');
 const o=await order(a,p.id);
 check(['draft','paid'].includes(o.phase)&&p.book===o.book&&Number.isInteger(p.page)&&faces[o.book][p.page],'Проверьте книгу, страницу и статус заказа.',409);
 check(jpeg(p.scene)&&jpeg(p.portrait)&&p.scene.length+p.portrait.length<4150000,'Нужны целая иллюстрация и портрет в JPEG до 3 МБ.');
 const input=request(p,o);
 const entry={order_id:o.id,book:o.book,page:p.page,attempt:p.attempt};
 // The only path to submit() is a successful, new INSERT into the page's unique slot.
 try{await db(a,'ost_jobs','POST',entry)}catch(e){
  if(e.http!==409)throw e;
  const j=await job(a,o.id,p.page);
  return res.json({existing:true,state:j?.state||'unknown',id:j?.provider_id||null})
 }
 let rep={};try{rep=await submit(input)}catch{}
 const update={state:rep.id?'accepted':[400,401,402,403,413,422].includes(rep.http)?'rejected':'unknown',provider_id:rep.id||null};
 const path=slot(o.id,p.page)+'&attempt=eq.'+p.attempt+'&state=eq.reserved';
 let recorded=false;
 try{recorded=(await db(a,path,'PATCH',update)).length===1}catch{}
 res.json({id:update.provider_id,state:update.state,recorded,http:rep.http})
});
