'use strict';
const $=id=>document.getElementById(id),defaults=['Айтал','Айаана','Мерида','Айаал','Виктория'];
const last=()=>books[book].length;
const widthOf=i=>i||book===3?421:210;
const eligible=()=>faces[book].map((p,i)=>p?i:-1).filter(i=>i>=0);

// The same edited lines are used for the reader, original names and PDF pages.
// Only the two text areas on the left need to cover the lettering in the artwork.
function drawStory(ctx,i,original){
 const first=book<2, merida=book===2, lena=book===3, inset=merida&&i===3;
 const lines=pageText(i,original), n=original?defaults[book]:nameOf();
 const x=first?23:lena?18:27, width=first?161:lena?164:154;
 const bg=first||merida?'#052533':lena?'#f9f4e8':'#0f2245';
 const font='Georgia, "Noto Serif", "Times New Roman", serif';
 ctx.textBaseline='alphabetic';
 ctx.fillStyle=bg;
 if(lena){
  ctx.fillRect(11,36,181,228);
  if(n!==defaults[book]){
   ctx.fillRect(11,12,182,14);
   ctx.font='bold 5.35px '+font;
   ctx.fillStyle='#163a60';
   ctx.fillText(n.toUpperCase()+' УОННА ӨЛҮӨНЭ ТУРУУК ХАЙАЛАРЫН КИСТЭЛЭҤЭ',x,23,168)
  }
 }else{
  const heading=lines.shift();
  if(merida){
   // Enclose the full text block while keeping the small second illustration visible.
   ctx.save();
   ctx.beginPath();
   if(ctx.roundRect)ctx.roundRect(14,12.7,186.5,267,7);
   else ctx.rect(14,12.7,186.5,267);
   ctx.lineWidth=.48;
   ctx.strokeStyle='#c9a868';
   ctx.stroke();
   if(inset){
    if(ctx.roundRect)ctx.roundRect(44.3,168.8,116.2,99.3,5.4);
    else ctx.rect(44.3,168.8,116.2,99.3);
   }
   ctx.fill('evenodd');
   ctx.fillStyle='#d5b674';
   ctx.fillRect(x,44,width,.46);
   ctx.restore()
  }else{
   ctx.fillRect(x-4,19,width+8,20);
   ctx.fillRect(x-4,48,width+8,214);
  }
  ctx.fillStyle=first?'#fff4d8':'#ffde99';
  let size=first?11:10.5;
  ctx.font='bold '+size+'px '+font;
  const tw=ctx.measureText(heading).width;
  if(tw>width)ctx.font='bold '+Math.max(7.5,size*width/tw)+'px '+font;
  ctx.fillText(heading,x,first?34.5:35.8,width)
 }
 const top=lena?38:51, bottom=lena?258:inset?158:258;
 const leading=first?1.32:1.28;
 for(let step=lena?130:100;step>=32;step--){
  const size=step/10;
  ctx.font=size+'px '+font;
  const rows=[];
  let h=0;
  for(const [j,p] of lines.entries()){
   if(j)h+=size*(lines[j-1].endsWith(':') ? .13 : .43);
   const accent=first&&(p.startsWith('—')||p.startsWith('«'));
   const color=lena?'#302418':accent?'#ffde9e':'#fff7e6';
   let line='';
   const push=()=>{rows.push([line,h,color]);h+=size*leading;line=''};
   for(const word of p.replace(/— /g,'—\u00a0').split(' ')){
    if(line&&ctx.measureText(line+' '+word).width>width)push();
    line+=(line?' ':'')+word
   }
   if(line)push()
  }
  h-=(leading-1)*size;
  if(h>bottom-top)continue;
  const baseline=(lena?(top+bottom-h)/2:top)+size*.79;
  for(const [line,dy,color] of rows){
   ctx.fillStyle=color;
   ctx.fillText(line,x,baseline+dy,width)
  }
  return
 }
 throw Error('Сократите имя или окончания, чтобы текст поместился.')
}
function drawCoverName(ctx){
 const n=nameOf();
 ctx.textAlign='center';
 if(book<2){
  ctx.fillStyle='#032531ee';ctx.fillRect(18,264,174,26);ctx.fillStyle='#ffe199';ctx.font='bold 12px Georgia,serif';ctx.fillText(n,105,281,163)
 }else if(book===3){
  ctx.fillStyle='#142d4b';ctx.fillRect(136,20,149,34);ctx.font='bold 26px Georgia,serif';ctx.fillStyle='#ffda8b';ctx.fillText(n,210,48,141)
 }else if(book===2){
  ctx.fillStyle='#041d29';ctx.fillRect(13,8,184,15);ctx.font='bold 14px Georgia,serif';ctx.fillStyle='#ffdc8a';ctx.fillText(n.toUpperCase(),105,21,171)
 }else{
  ctx.fillStyle='#102346';ctx.fillRect(10,9,190,23);ctx.fillStyle='#ffda8b';ctx.font='bold 14px Georgia,serif';ctx.fillText(n,105,28,186)
 }
}

let book=0,page=0,photo=null,patches={},busy=false,orig=false,revision=0,cache={};
const title=()=>$('choice').options[book].textContent;
const nameOf=()=>$('kid').value.trim()||defaults[book];
function forms(n){
 // Suggested forms only. The reader can override both, including for borrowed names.
 const t=n.toLowerCase(),v=t.match(/[аоэиыүөуёяюе]/gu)?.pop()||'а';
 const back=/[аоыуюяё]/u.test(t)&&!/[үө]/u.test(t);
 const wide=v==='ө'?'ө':v==='о'&&!/[яюеё]/u.test(t)?'о':!back&&'эиеү'.includes(v)?'э':'а';
 const narrow='оуёю'.includes(v)?'у':'үө'.includes(v)?'ү':!back&&'эие'.includes(v)?'и':'ы';
 if(/[аоэиыүөуёяюе]$/u.test(t))return [n+'ҕ'+wide,n+'н'+narrow];
 let stem=n.replace(/ь$/iu,''),last=stem.slice(-1).toLowerCase();
 let dative=stem;
 if(last==='н')dative=stem.slice(0,-1)+'ҥҥ';
 else if(last==='т')dative=stem.slice(0,-1)+(/рт$/iu.test(stem)?'к':'кк');
 else if(last==='х')dative=stem+'х';
 else if('мҥ'.includes(last))dative=stem+'ҥ';
 else if('кпсчцшфжщзв'.includes(last))dative=stem+'к';
 else dative=n+'г';
 let acc=stem;
 const voiced={к:'г',х:'ҕ',с:'һ',п:'б',ф:'б',ж:'һ',з:'һ',ц:'һ',ш:'һ',щ:'һ'};
 if(/рт$/iu.test(stem))acc=stem.slice(0,-1)+'д';
 else if(voiced[last]&&/[аоэиыүөуёяюе].$/iu.test(stem))acc=stem.slice(0,-1)+voiced[last];
 return [dative+wide,acc+narrow]
}
function auto(){let [a,b]=forms(nameOf());$('toKid').value=a;$('objKid').value=b}
function pageText(i,original=false){
 const paragraphs=books[book][i-1];
 if(original)return paragraphs.slice();
 const n=nameOf(), [a,b]=forms(n);
 const to=$('toKid').value.trim()||a, object=$('objKid').value.trim()||b;
 const names=[/Айталга|Айтал/gu,/Айаананы|Айаанаҕа|Айаана/gu,/Меридаҕа|Мерида/gu,/Айаалга|Айаал/gu,/Викторияны|Виктория/gu];
 return paragraphs.map(p=>p.replace(names[book],m=>m===defaults[book]?n:m.endsWith('ны')?object:to))
}
function canvas(w,h=w){let c=document.createElement('canvas');c.width=w;c.height=h;return c}
function load(src){return new Promise((ok,no)=>{const a=new Image();a.onload=()=>ok(a);a.onerror=()=>no(Error('Не удалось открыть изображение.'));a.src=src})}
function art(i){let path=''+book+i+'.webp';if(Object.keys(cache).length>4)cache={};return cache[path]??=load(pictures[path]||'art/'+path)}
function faceContext(i,img){
 const [x,y,w,h]=faces[book][i],s=Math.max(w,h)*3.65,ratio=img.width/widthOf(i);
 return {x,y,w,h,s,ratio}
}
function patch(ctx,img,i){
 const {x,y,w,h,s}=faceContext(i,img),layer=canvas(640),l=layer.getContext('2d');
 l.drawImage(patches[i],0,0,640,640);l.globalCompositeOperation='destination-in';
 l.translate(320,320);l.scale(w*640/s,h*640/s);
 let mask=l.createRadialGradient(0,0,.68,0,0,1);mask.addColorStop(0,'black');mask.addColorStop(1,'transparent');l.fillStyle=mask;l.fillRect(-6,-6,12,12);
 ctx.drawImage(layer,x-s/2,y-s/2,s,s)
}
async function render(i,original=false){
 const img=await art(i),c=canvas(img.width,img.height),ctx=c.getContext('2d');
 ctx.drawImage(img,0,0);
 ctx.scale(c.width/widthOf(i),c.height/298);
 if(!original&&patches[i])patch(ctx,img,i);
 if(i)drawStory(ctx,i,original);
 else if(!original&&nameOf()!==defaults[book])drawCoverName(ctx);
 return c
}
function note(s){$('note').textContent=s;$('feedback').textContent=s}
async function show(){
 const token=++revision;controls();
 $('words').textContent=page?pageText(page,orig).join('\n\n'):'';
 if(!page)$('words').hidden=true;
 try{let c=await render(page,orig);if(token!==revision)return;
 let dest=$('sample');dest.width=c.width;dest.height=c.height;dest.className=page?'':'cover';dest.getContext('2d').drawImage(c,0,0)
 }catch(e){note(e.message)}
}
$('kid').oninput=()=>{orig=false;auto();show()};for(let id of ['objKid','toKid'])$(id).oninput=()=>{orig=false;show()};
$('next').onclick=()=>{if(page<last()){page++;show()}};$('prev').onclick=()=>{if(page){page--;show()}};
$('text').onclick=()=>{$('words').hidden=!$('words').hidden};
$('original').onclick=()=>{orig=!orig;show()};
$('big').onclick=()=>{$('image').src=$('sample').toDataURL();$('large').showModal()};
$('exit').onclick=()=>$('large').close();$('large').onclose=()=>$('image').removeAttribute('src');
function crop(){
 const w=photo.width,h=photo.height,s=Math.min(w,h)/+$('zoom').value;
 $('thumb').getContext('2d').drawImage(photo,(w-s)*(1 + +$('dx').value)/2,(h-s)*(1 + +$('dy').value)/2,s,s,0,0,768,768)
}
async function pdfFile(getPage){
 const count=last()+1;let chunks=[],off=0,offsets=[0],encoder=new TextEncoder();
 function add(v){let bytes=typeof v==='string'?encoder.encode(v):v;chunks.push(bytes);off+=bytes.length}
 function obj(id,body,stream){offsets[id]=off;add(id+' 0 obj\n<<'+body+(stream?' /Length '+stream.length:'')+'>>\n');if(stream){add('stream\n');add(stream);add('\nendstream\n')}add('endobj\n')}
 add('%PDF-1.4\n%âãÏÓ\n');obj(1,'/Type /Catalog /Pages 2 0 R');obj(2,'/Type /Pages /Count '+count+' /Kids ['+Array.from({length:count},(_,i)=>(i*3+3)+' 0 R').join(' ')+']');
 for(let i=0;i<count;i++){
 let c=await getPage(i),w=widthOf(i)*2,k=i*3+3;
 let jpeg=await new Promise((ok,no)=>c.toBlob(blob=>blob?ok(blob):no(Error('Не удалось собрать PDF.')),'image/jpeg',.95));
 obj(k,'/Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' 595] /Resources << /XObject << /Im '+(k+1)+' 0 R >> >> /Contents '+(k+2)+' 0 R');
 obj(k+1,'/Type /XObject /Subtype /Image /Width '+c.width+' /Height '+c.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',new Uint8Array(await jpeg.arrayBuffer()));
 obj(k+2,'',encoder.encode('q '+w+' 0 0 595 0 0 cm /Im Do Q'));
 }
 let start=off;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let o of offsets.slice(1))add(String(o).padStart(10,'0')+' 00000 n \n');
 add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF');return new Blob(chunks,{type:'application/pdf'})
}
for(const card of document.querySelectorAll('[data-read]')){
 if(matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches){
 card.onpointermove=e=>{let a=card.getBoundingClientRect();card.style.setProperty('--x',(0.5-(e.clientY-a.top)/a.height)*9+'deg');card.style.setProperty('--y',((e.clientX-a.left)/a.width-.5)*9+'deg')};card.onpointerleave=()=>card.removeAttribute('style')}
}
