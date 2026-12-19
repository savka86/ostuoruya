'use strict';
const pictures={},studio=/^\/studio\/?$/.test(location.pathname),backup=location.hostname.endsWith('.github.io');
const text=(id,t)=>{$(id).textContent=t};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dateLabel=v=>{const d=new Date(typeof v==='number'&&v<1e12?v*1000:v);return isNaN(+d)?'':d.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})};
const titleOf=b=>$('choice').options[b].textContent;
const labels={draft:'Черновик',waiting:'Ждёт оплаты',paid:'Оплата подтверждена',ready:'Готова',cancelled:'Отменён'};
const states={reserved:'Обработка зарегистрирована',unknown:'Нужно проверить историю',accepted:'Запрос принят',complete:'Рисунок готов',failed:'Обработка завершилась с ошибкой',rejected:'Запрос отклонён'};
let active=null, jobs={}, applied={},signed=false, offset=0, listKind='',listPage=1,stopped=false,opened=false;
const memory=(k,fallback={})=>JSON.parse(localStorage.getItem(k)||'null')??fallback;
const save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const currentKey=()=> 'ost-3-book-'+book;
const ledgerKey=()=> 'ost-3-log-'+active.id;
const chosenKey=()=> 'ost-3-approved-'+active.id;
function restorable(){
 if(!active||!signed)return [];
 const saved=safeRead(chosenKey());
 return eligible().filter(i=>!patches[i]&&saved[i]&&saved[i]===jobs[i]?.provider_id&&jobs[i]?.state==='complete')
}
const receiptKey='ost-3-orders';
const pageLabel=i=>i?'Страница '+i:'Обложка';
const receipt=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
function safeRead(k,fallback={}){try{return memory(k,fallback)}catch{return fallback}}
function legacy(i){return safeRead('ostuoruya-paid-v2')[book+':'+i]}
async function call(route,body){
 let r;
 try{
  r=await fetch('/api/'+route,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json','X-Ost':'3'},body:JSON.stringify(body),signal:AbortSignal.timeout(54000)})
 }catch{throw Error('Соединение прервано. Проверьте журнал и историю Polza.ai. Повторная обработка автоматически не запускается.')}
 if(r.ok&&r.headers.get('content-type')?.startsWith('image/')){
  const blob=await r.blob();
  if(body.action==='restore'&&body.id===active?.id&&jobs[body.page]&&!r.headers.get('X-Ost-Sync'))jobs[body.page].state='complete';
  return blob
 }
 const data=await r.json().catch(()=>({}));
 if(!r.ok||data.error)throw Error(data.error|| (r.status===413?'Слишком большой файл.':'Сервис временно недоступен (HTTP '+r.status+'). Проверьте журнал или откройте готовый файл.'));
 return data
}
function decision(heading,description,label){
 const d=$('approval');
 text('approveTitle',heading);text('approveText',description);text('approve',label);
 return new Promise(resolve=>{
  let yes=false;d.onclose=()=>resolve(yes);$('refuse').onclick=()=>d.close();
  $('approve').onclick=()=>{yes=true;d.close()};d.showModal()
 })
}
function addRow(parent,t,sub,onClick){
 const b=document.createElement('button'),small=document.createElement('small');
 b.textContent=t;small.textContent=sub;b.append(small);b.onclick=onClick;parent.append(b)
}
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function controls(){
 $('prev').disabled=!page;$('next').disabled=page===last();$('text').hidden=!page;
 text('original',orig?'Моя версия':'Оригинал');
 text('page',(page?page+' / '+last():'Обложка')+(orig?' · оригинал':''));
 const canRead=signed||opened;
 $('pdf').hidden=!canRead;$('pdf').disabled=orig;
 text('hint',canRead?'В книгу включено изменённых рисунков — '+Object.keys(patches).length+' из '+eligible().length+'.':'Листайте книгу и проверьте, как имя выглядит в тексте.');
 if(!signed)return;
 const j=jobs[page],face=faces[book][page],editable=!active||['draft','paid'].includes(active.phase);
 text('current',active?labels[active.phase]+' · '+active.id:'Книга для пробы · '+title());
 text('slotStatus',pageLabel(page)+' · '+(!face?'Нет лица для замены':j?(states[j.state]||'Запрос сохранён')+(j.provider_id?' · '+j.provider_id:''):patches[page]?'Рисунок применён':'Запросов в этой книге нет'));
 $('restore').hidden=!face||!(j||legacy(page));$('restore').textContent=(j?.provider_id||legacy(page)?.id)?'Вернуть рисунок по журналу':'Проверить запись в журнале';
 $('recoverBlock').hidden=!face;$('config').hidden=!face||!editable||(!active&&!page&&book===4&&new URLSearchParams(location.search).get('restore')==='5');
 $('try').hidden=page!==0||(!active&&book===4&&new URLSearchParams(location.search).get('restore')==='5');$('paint').hidden=!page;
 $('try').disabled=$('paint').disabled=!!j||!!patches[page];
 $('markPaid').hidden=active?.phase!=='waiting';$('issue').hidden=active?.phase!=='paid';
 const count=restorable().length;
 $('recall').hidden=!count;
 text('recall','Вернуть применённые рисунки · '+count+' · без оплаты');
 const board=$('journal');board.replaceChildren();
 for(const i of eligible()){
  const b=document.createElement('button');b.textContent=(i||'Обложка')+(patches[i]?' ✓':jobs[i]?' •':'');
  b.className=(i===page?'here ':'')+(patches[i]?'done':'');b.title=pageLabel(i);
  b.onclick=()=>{if(!busy){page=i;orig=false;note('');show()}};board.append(b)
 }
}
function lock(v){
 busy=v;
 for(const id of ['create','library','mine','office']){
  const el=$(id);
  if(id==='create'){
   for(const node of el.querySelectorAll('button:not(#stop),input,select,summary'))node.inert=v
  }else el.inert=v
 }
 if(!v){$('stop').hidden=true;controls()}
}
async function run(work){
 if(busy)return;
 lock(true);stopped=false;
 try{await work()}catch(e){note(e.message||'Не удалось выполнить действие.')}finally{lock(false)}
}
function clearPhoto(){
 photo=null;$('photo').value='';$('portrait').hidden=true;$('thumb').width=768;$('agree').checked=false;
 $('zoom').value=1;$('dx').value=$('dy').value=0
}
function choose(n){
 active=null;jobs={};applied={};opened=false;patches={};cache={};clearPhoto();
 book=n;page=0;orig=false;$('choice').selectedIndex=n;$('kid').placeholder=defaults[n];$('kid').value='';
 $('whom').hidden=![1,4].includes(n);$('mediaId').value='';$('words').hidden=true;
 $('request').disabled=false;text('buyerStatus','');auto();note('');show()
}
function canLeave(){return !Object.keys(patches).length||confirm('Сменить книгу? Изменения на экране и портрет будут убраны. Сначала сохраните нужный PDF.')}
$('choice').onchange=()=>{
 const next=$('choice').selectedIndex;
 if(busy||!canLeave()){$('choice').selectedIndex=book;return}
 run(async()=>{choose(next);if(signed)await resume()})
};
document.querySelectorAll('[data-read]').forEach(b=>b.onclick=()=>{
 if(!busy&&canLeave()){choose(+b.dataset.read);$('create').scrollIntoView()}
});
function adopt(data){
 active=data.order;jobs={};
 for(const j of data.jobs)jobs[j.page]=j;
 if(signed){
  const local=safeRead(ledgerKey());
  for(const [i,j] of Object.entries(local))if(!jobs[i]?.provider_id&&(!jobs[i]||jobs[i].attempt===j.attempt))jobs[i]=j;
  save(currentKey(),active.id)
 }
 controls()
}
async function resume(){
 const id=memory(currentKey(),null);
 if(id){
  const info=await call('orders',{action:'open',id});
  if(info.order.book===book)adopt(info)
 }
}
async function draft(){
 if(active)return;
 const id=memory(currentKey(),null);
 if(id){await resume();if(active)return}
 const next=crypto.randomUUID();
 save(currentKey(),next);
 try{adopt(await call('orders',{action:'draft',id:next,book}))}
 catch(e){if(memory(currentKey(),null)===next)localStorage.removeItem(currentKey());throw e}
}
$('new').onclick=()=>run(async()=>{
 if(!await decision('Создать отдельную книгу?','Текущие записи останутся в заказах. Портрет и открытые на экране изменения будут убраны. Для восстановления прошлой обработки откройте прежний заказ.','Создать черновик'))return;
 const prev=memory(currentKey(),null);localStorage.removeItem(currentKey());choose(book);
 try{await draft();note('Открыт отдельный черновик.')}catch(e){if(prev)save(currentKey(),prev);throw e}
});
async function orderList(){
 const box=$('orders');text('orders','Загружаю заказы…');
 const data=await call('orders',{action:'list',offset});
 box.replaceChildren();
 if(!data.orders.length)text('orders','Пока нет записей.');
 for(const o of data.orders)addRow(box,titleOf(o.book)+' · '+labels[o.phase],dateLabel(o.created_at)+' · '+o.id,()=>run(async()=>{
  if(!canLeave())return;
  const info=await call('orders',{action:'open',id:o.id});choose(o.book);adopt(info);$('orderPane').open=false;
  note('Книга открыта. Точкой отмечены записи в журнале. Выберите страницу и верните рисунок.');await show()
 }));
 $('earlier').disabled=!offset;$('later').disabled=data.orders.length<50
}
$('orderPane').ontoggle=()=>{if($('orderPane').open)run(orderList)};
$('refresh').onclick=()=>run(orderList);
$('earlier').onclick=()=>run(async()=>{offset=Math.max(0,offset-50);await orderList()});
$('later').onclick=()=>run(async()=>{offset+=50;await orderList()});
$('markPaid').onclick=()=>run(async()=>{
 if(await decision('Оплата получена?','Подтвердите получение 500 ₽ за заказ '+active.id+'. Деньги через сайт не переводятся.','Получил 500 ₽')){
  adopt(await call('orders',{action:'paid',id:active.id,confirm:true}));note('Заказ оплачен. Можно готовить иллюстрации.')
 }
});
$('issue').onclick=()=>run(async()=>{
 const pages=Object.keys(applied).map(Number);
 if(!pages.length||pages.length!==Object.keys(patches).length)throw Error('Для выдачи нужны применённые рисунки с ID Polza.ai. Книгу с локальными файлами передайте лично, скачав PDF.');
 if(await decision('Выдать книгу покупателю?','Заказ '+active.id+'\nИзменённых рисунков — '+pages.length+' из '+eligible().length+'. Остальные останутся исходными. Проверьте книгу и сохраните свою копию PDF. После выдачи набор страниц фиксируется.','Выдать книгу')){
  adopt(await call('orders',{action:'issue',id:active.id,pages,confirm:true}));note('Книга доступна покупателю в «Моих книгах».')
 }
});
function myBooks(){
 const box=$('myOrders');box.replaceChildren();
 const orders=safeRead(receiptKey,[]);
 if(!orders.length)text('myOrders','Здесь появятся ваши книги.');
 for(const r of orders)addRow(box,titleOf(r.book)+' · '+(labels[r.phase]||'Проверить заказ'),r.id,()=>run(()=>openMine(r)))
}
async function openMine(r){
 if(!canLeave())return;
 const info=await call('orders',{action:'mine',id:r.id,receipt:r.receipt});
 choose(info.order.book);adopt(info);
 const list=memory(receiptKey,[]);const item=list.find(x=>x.id===r.id);if(item)item.phase=active.phase;save(receiptKey,list);
 myBooks();$('request').disabled=true;$('create').scrollIntoView();text('buyerStatus',labels[active.phase]+'\n'+r.id);
 if(active.phase!=='ready'){note('Сообщите автору номер заказа. Оплата и передача портрета согласуются лично.');return}
 for(const j of info.jobs){
  note('Загружаю рисунок · '+pageLabel(j.page));
  const blob=await call('status',{action:'download',id:r.id,receipt:r.receipt,page:j.page});
  if(!(blob instanceof Blob))throw Error('Рисунок ещё не загрузился. Откройте заказ повторно или свяжитесь с автором.');
  patches[j.page]=await extractFace(await imageFrom(blob),j.page)
 }
 opened=true;note('Книга готова. Укажите имя героя в этом браузере и скачайте PDF.');await show()
}
$('request').onclick=()=>run(async()=>{
 if(!await decision('Оформить заказ за 500 ₽?',title()+'\nСайт запишет номер заказа и выбранную сказку. Портрет и имя остаются у вас. Оплата по договорённости с автором.','Оформить заказ'))return;
 const orders=memory(receiptKey,[]);
 let r=orders.find(o=>o.book===book&&!o.phase);
 if(!r){
  r={id:crypto.randomUUID(),receipt:receipt(),book};orders.unshift(r);save(receiptKey,orders)
 }
 const info=await call('orders',{action:'request',...r});
 r.phase=info.order.phase;save(receiptKey,orders);myBooks();
 text('buyerStatus','Заказ оформлен. Сохраните номер и сообщите его автору.\n'+r.id);
 note('Заказ сохранён в «Моих книгах» на этом устройстве.');$('request').disabled=true
});
$('mineRefresh').onclick=()=>run(async()=>{
 const items=memory(receiptKey,[]);
 for(const r of items){
  const info=await call('orders',{action:r.phase?'mine':'request',id:r.id,book:r.book,receipt:r.receipt});
  r.phase=info.order.phase
 }
 save(receiptKey,items);myBooks()
});
async function imageFrom(blob){
 if(!/^image\/(?:jpeg|png|webp)$/.test(blob.type)||blob.size>15*1024*1024)throw Error('Выберите JPG, PNG или WebP до 15 МБ.');
 const u=URL.createObjectURL(blob);
 try{const im=await load(u);if(Math.min(im.width,im.height)<128||im.width*im.height>50000000)throw Error('Проверьте размер изображения.');return im}
 finally{URL.revokeObjectURL(u)}
}
$('photo').onchange=()=>run(async()=>{
 const f=$('photo').files[0];if(!f)return;
 clearPhoto();if(f.size>12582912)throw Error('Выберите портрет до 12 МБ.');
 photo=await imageFrom(f);$('portrait').hidden=false;crop();note('Портрет находится на устройстве. Проверьте, что в кадре одно лицо и видны лоб и подбородок.')
});
$('clear').onclick=()=>{clearPhoto();note('Портрет удалён. Готовые рисунки сохранены в текущем просмотре.')};
for(const id of ['zoom','dx','dy'])$(id).oninput=()=>{if(photo){crop();$('agree').checked=false}};
function fullScene(im,i){
 const f=layout(book,i),k=Math.ceil(Math.max(im.width/f.source,im.height/298));
 const c=canvas(f.w*k,f.h*k),ctx=c.getContext('2d');
 ctx.fillStyle='#18223c';ctx.fillRect(0,0,c.width,c.height);
 ctx.drawImage(im,f.x*k,f.y*k,f.source*k,298*k);
 return c
}
function pair(scene,portrait){
 for(const quality of [.965,.92,.865,.81]){
  const a=scene.toDataURL('image/jpeg',quality),b=portrait.toDataURL('image/jpeg',quality);
  if(a.length<2800000&&b.length<2800000&&a.length+b.length<4150000)return {scene:a,portrait:b}
 }
 throw Error('Размер иллюстрации слишком большой. Запрос не отправлен.')
}
async function extractFace(im,i,raw=false){
 const ratio=im.width/im.height,f=layout(book,i),native=f.source/298;
 const {x,y,s}=faceContext(i,await art(i)),c=canvas(640),ctx=c.getContext('2d');
 if(!raw&&Math.abs(ratio-1)<.065){
  ctx.drawImage(im,0,0,640,640);return c
 }
 const padded=!raw&&Math.abs(ratio-f.w/f.h)<Math.abs(ratio-native);
 if(Math.abs(ratio/(padded?f.w/f.h:native)-1)>.075)throw Error('Выберите полный разворот, обложку или квадратный фрагмент лица.');
 const kx=im.width/(padded?f.w:f.source),ky=im.height/(padded?f.h:298);
 ctx.drawImage(im,(x-s/2+(padded?f.x:0))*kx,(y-s/2+(padded?f.y:0))*ky,s*kx,s*ky,0,0,640,640);
 return c
}
function compareImage(id,im){
 const c=$(id);c.width=c.height=320;const ctx=c.getContext('2d');
 ctx.drawImage(im,0,0,320,320);return ctx.getImageData(100,100,120,120).data
}
async function preview(blob,i,ref=null){
 const part=await extractFace(await imageFrom(blob),i),base=await extractFace(await art(i),i,true);
 const before=compareImage('before',base),after=compareImage('after',part);
 $('faceRef').hidden=!photo;if(photo)compareImage('reference',$('thumb'));
 let diff=0;for(let j=0;j<before.length;j++)if(j%4!==3)diff+=Math.abs(before[j]-after[j]);
 const close=diff/(before.length*.75)<11;
 text('reviewTitle',pageLabel(i)+' · Проверьте рисунок и сходство');
 text('difference',close?'Рисунки почти одинаковые. Проверьте лицо, прежде чем применять.':'Проверьте глаза, улыбку и положение лица. В книгу попадёт только область лица. Сохраните копию рисунка у себя.');
 $('saveResult').onclick=()=>download(blob,'Ostuoruya-'+book+'-'+i+'.'+blob.type.split('/')[1]);
 const d=$('compare');
 const yes=await new Promise(resolve=>{
  let apply=false;d.onclose=()=>resolve(apply);
  $('apply').onclick=()=>{apply=true;d.close()};$('discard').onclick=()=>d.close();d.showModal()
 });
 $('saveResult').onclick=null;
 if(!yes){note('Рисунок не применён. Для повторного просмотра используйте журнал или файл.');return}
 let message='Рисунок применён. Проверьте страницу в книге.';
 delete applied[i];
 if(ref&&(!active||['draft','paid'].includes(active.phase))){
  try{
   if(!active)await draft();
   if(jobs[i]?.provider_id!==ref||jobs[i]?.state!=='complete'){
    await call('status',{action:'bind',id:active.id,page:i,ref,confirm:true});
    jobs[i]={provider_id:ref,state:'complete'}
   }
   applied[i]=ref
  }catch(e){message='Рисунок применён только на устройстве. '+e.message+' Сохраните PDF.'}
 }
 if(active){
  try{
   const saved=memory(chosenKey());
   if(applied[i])saved[i]=applied[i];else delete saved[i];
   save(chosenKey(),saved)
  }catch{message+=' Сохраните PDF. Браузер не смог запомнить выбор.'}
 }
 patches[i]=part;page=i;orig=false;await show();note(message)
}
async function poll(query,i,ref){
 $('stop').hidden=false;
 try{
  for(let n=0;n<36&&!stopped;n++){
   note('Получаю готовый рисунок · '+ref+'. Нового списания нет.');
   const blob=await call('status',query);
   if(stopped)break;
   if(blob instanceof Blob){$('stop').hidden=true;return await preview(blob,i,ref)}
   if(!blob.pending)throw Error('Нет готового изображения. Выберите рисунок из файлов Polza.ai.');
   note('Рисунок готовится · '+ref+'. Можно вернуться позже.');await sleep(4000)
  }
  note('Ожидание остановлено. Верните рисунок по ID '+ref+' без нового запуска.')
 }finally{$('stop').hidden=true}
}
$('stop').onclick=()=>{stopped=true;note('Останавливаю ожидание. Если запрос уже принят, он продолжит выполняться в Polza.ai.')};
async function restore(){
 const i=page;
 if(active)adopt(await call('orders',{action:'open',id:active.id}));
 const j=jobs[i],old=legacy(i);
 if(j?.provider_id){
  const found=safeRead(ledgerKey())[i];
  const query=found?.recorded===false?{action:'find',ref:j.provider_id}:{action:'restore',id:active.id,page:i};
  return poll(query,i,j.provider_id)
 }
 if(!j&&old?.id)return poll({action:'find',ref:old.id},i,old.id);
 $('lookup').open=true;note('В журнале нет ID. Найдите готовый рисунок в истории или среди файлов. Повторный запуск для этой записи заблокирован.');
 await browse('history',1)
}
$('restore').onclick=()=>run(restore);
$('recall').onclick=()=>run(async()=>{
 const items=restorable(),missed=[];
 $('stop').hidden=false;
 let count=0;
 for(const i of items){
  if(stopped)break;
  note('Возвращаю рисунки без оплаты · '+pageLabel(i));
  try{
   const blob=await call('status',{action:'restore',id:active.id,page:i});
   if(!(blob instanceof Blob))throw Error();
   patches[i]=await extractFace(await imageFrom(blob),i);
   applied[i]=jobs[i].provider_id;count++
  }catch{missed.push(pageLabel(i))}
 }
 orig=false;await show();
 note('Восстановлено без оплаты — '+count+' из '+items.length+'.'+(missed.length?' Проверьте вручную — '+missed.join(', ')+'.':''))
});
async function browse(kind,index){
 listKind=kind;listPage=index;
 const box=$('found');text('found','Получаю список…');
 $('pagination').hidden=true;
 let items;
 try{({items}=await call('status',{action:kind,index}))}catch(e){text('found','Список недоступен.');throw e}
 box.replaceChildren();if(!items.length)text('found','Записей нет.');
 for(const item of items){
  const ref=kind==='files'&&!item.id.startsWith('file_')?'storage_'+item.id:item.id;
  addRow(box,[item.previous?'Ранее оплаченная обложка':'',dateLabel(item.at),item.title,item.status].filter(Boolean).join(' · '),item.id,()=>run(async()=>{
   $('mediaId').value=ref;await poll({action:'find',ref},page,ref)
  }))
 }
 $('pagination').hidden=index===1&&items.length<30;$('backList').disabled=index<=1;$('moreList').disabled=items.length<30
}
for(const kind of ['files','history'])$(kind).onclick=()=>run(()=>browse(kind,1));
$('backList').onclick=()=>run(()=>browse(listKind,listPage-1));
$('moreList').onclick=()=>run(()=>browse(listKind,listPage+1));
$('retrieve').onclick=()=>run(()=>{
 const ref=$('mediaId').value.trim();
 if(!/^[a-zA-Z0-9_-]{3,160}$/.test(ref))throw Error('Вставьте ID запроса Polza.ai или выберите запись в истории.');
 return poll({action:'find',ref},page,ref)
});
$('manual').onchange=()=>run(async()=>{
 const f=$('manual').files[0];$('manual').value='';if(f)await preview(f,page)
});
async function generate(){
 const i=page;
 if(!signed||!faces[book][i])return;
 if(!photo||!$('agree').checked)throw Error('Добавьте портрет и подтвердите согласие на обработку.');
 if(jobs[i])return restore();
 if(patches[i])throw Error('Рисунок уже применён.');
 if(!active&&book===4&&i===0&&new URLSearchParams(location.search).get('restore')==='5'){
  $('lookup').open=true;throw Error('Это восстановление оплаченной обложки. Используйте историю или готовый файл. Для новой обработки нажмите «Новая книга».')
 }
 const old=memory('ostuoruya-paid-v2')[book+':'+i];
 if(old&&!active){$('lookup').open=true;throw Error('Нашлась предыдущая обработка. Используйте «Вернуть рисунок по журналу». Для другой книги откройте новый черновик.')}
 if(!active){
  const list=await call('orders',{action:'list'});
  const recent=list.orders.find(o=>o.book===book&&['draft','paid'].includes(o.phase));
  if(recent)throw Error('В заказах уже есть такая сказка. Откройте её в журнале или нажмите «Новая книга» для другого заказа.')
 }
 const images=pair(fullScene(await art(i),i),$('thumb'));
 if(!await decision('Один платный рисунок',title()+' · '+pageLabel(i)+'\nБудут отправлены целая иллюстрация и портрет. Polza.ai спишет стоимость одного запроса по тарифу модели. Если вы уже заказывали этот рисунок, отмените и выберите «Найти рисунок».','Отправить и оплатить'))return;
 const reserve=async()=>{
  if(!active)await draft();
  if(active.book!==book||!['draft','paid'].includes(active.phase))throw Error('Выберите открытый черновик или оплаченный заказ.');
  const id=active.id,k=ledgerKey(),ledger=memory(k);
  if(ledger[i]||jobs[i])return null;
  const j={state:'reserved',attempt:crypto.randomUUID()};
  ledger[i]=j;save(k,ledger);jobs[i]=j;controls();
  return {id,k,j}
 };
 const claim=navigator.locks?await navigator.locks.request('ostuoruya-'+book,reserve):await reserve();
 if(!claim)return restore();
 const {id,k,j}=claim;
 note('Запрос зарегистрирован. Не закрывайте страницу до получения номера.');
 const r=await call('generate',{id,book,page:i,attempt:j.attempt,...images,confirm:true,consent:true});
 const ledger=memory(k);jobs[i]=ledger[i]={...j,provider_id:r.id,state:r.state,recorded:r.recorded};controls();
 if(r.id)$('mediaId').value=r.id;
 try{save(k,ledger)}catch{throw Error('Сохраните ID вручную — '+(r.id||'проверьте историю Polza.ai'))}
 if(!r.id){
  $('lookup').open=true;
  const why=({402:'Проверьте баланс Polza.ai.',401:'Проверьте ключ Polza.ai.',403:'Нет доступа к модели.',422:'Модель отклонила данные.'})[r.http]||'ID не получен.';
  throw Error(why+' Проверьте историю Polza.ai. Повторный запуск этой страницы заблокирован.')
 }
 await poll(r.recorded===false?{action:'find',ref:r.id}:{action:'restore',id,page:i},i,r.id)
}
$('try').onclick=$('paint').onclick=()=>run(generate);
$('pdf').onclick=()=>run(async()=>{
 if(!(signed||opened)||orig)return;
 const count=Object.keys(patches).length;
 if(signed&&count<eligible().length&&!await decision('Собрать текущую версию?','Изменено рисунков — '+count+' из '+eligible().length+'. Остальные останутся исходными.','Скачать PDF'))return;
 const blob=await pdfFile(i=>{note('Собираю PDF · '+(i+1)+' / '+(last()+1));return render(i)});
 download(blob,title()+' — '+nameOf()+'.pdf');note('PDF готов.')
});
async function startStudio(){
 signed=true;$('login').hidden=true;$('office').hidden=false;$('tools').hidden=false;$('create').hidden=false;
 const selected=Number(new URLSearchParams(location.search).get('restore'));
 choose(selected>=1&&selected<=5?selected-1:0);
 await run(async()=>{
  await resume();
  if(selected===5&&!active&&!jobs[0]){
   $('lookup').open=true;
   note('Ищу ранее оплаченный рисунок обложки среди файлов Polza.ai…');
   let ref=null;
   try{ref=(await call('status',{action:'previous'})).ref}catch{}
   if(ref){
    $('mediaId').value=ref;
    await poll({action:'find',ref},0,ref)
   }else note('Не удалось однозначно определить прежнюю обложку в последних файлах. Откройте историю или выберите сохранённый рисунок. Новых списаний нет.')
  }
 })
}
async function login(code){
 $('enter').disabled=$('access').disabled=true;
 try{
  if(!/^[a-f0-9]{48}$/.test(code))throw Error('Выберите Ostuoruya_Studio.txt или введите код из этого файла.');
  text('loginMessage','Проверяю доступ…');
  const r=await call('studio',{action:'login',code});
  if(r.owner)await startStudio()
 }catch(e){text('loginMessage',e.message)}finally{$('code').value=$('access').value='';$('enter').disabled=$('access').disabled=false}
}
$('access').onchange=async()=>{
 const f=$('access').files[0];if(!f)return;
 const raw=f.size<=8192?await f.text():'';
 await login(raw.match(/^[a-f0-9]{48}$/m)?.[0]||'')
};
$('enter').onclick=()=>login($('code').value.trim());
$('code').onkeydown=e=>{if(e.key==='Enter')$('enter').click()};
$('logout').onclick=()=>run(async()=>{
 if(!canLeave())return;await call('studio',{action:'logout'});location.replace('/studio')
});
window.addEventListener('pageshow',e=>{if(e.persisted&&studio)location.reload()});
async function init(){
 if(studio){
  document.body.classList.add('studio');$('create').hidden=true;$('login').hidden=false;
  try{if((await call('studio',{action:'session'})).owner)await startStudio()}catch(e){text('loginMessage',e.message)}
  return
 }
 if(backup){
  $('mine').hidden=$('customer').hidden=true;$('backup').hidden=false;
  $('savedLink').href='https://ostuoruya.vercel.app/#mine';$('toStudio').href='https://ostuoruya.vercel.app/studio';
  note('Загружаю иллюстрации…');
  const source=await (await fetch('art-source.txt')).text();
  const parts=source.split('const pictures=');
  Object.assign(pictures,JSON.parse(parts[1].split(';</script>')[0]));
  const bg=[...parts[0].matchAll(/url\((data:image\/webp;base64,[A-Za-z0-9+/=]+)\)/g)];
  bg.forEach(([_,url],i)=>document.documentElement.style.setProperty('--art'+i,'url("'+url+'")'))
 }
 choose(0);myBooks()
}
init().catch(e=>note(e.message));
