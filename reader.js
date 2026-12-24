'use strict';
const $=id=>document.getElementById(id);
const {defaults,forms,allowed,edition,titles}=libraryLayout;
let book=0,page=0,busy=false,orig=false,revision=0,cache={};
const last=()=>books[book].length;
const nameOf=()=>$('kid').value.trim()||defaults[book];
const details=()=>({book,name:nameOf(),to:$('toKid').value.trim(),obj:$('objKid').value.trim()});
const pageText=(i,source)=>edition(details()).pageText(i,source);
function auto(){let [a,b]=forms(nameOf());$('toKid').value=a;$('objKid').value=b}
function canvas(w,h=w){let c=document.createElement('canvas');c.width=w;c.height=h;return c}
function load(src){return new Promise((ok,no)=>{const a=new Image();a.onload=()=>ok(a);a.onerror=()=>no(Error('Не удалось открыть изображение.'));a.src=src})}
function art(i){let path=''+book+i+'.webp';if(Object.keys(cache).length>4)cache={};return cache[path]??=load(pictures[path]||'art/'+path)}

async function render(i,original=false){
 const copy=edition(details()),img=await art(i),c=canvas(img.width,img.height);
 copy.draw(c.getContext('2d'),img,i,original);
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
for(const card of document.querySelectorAll('[data-read]')){
 if(matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches){
 card.onpointermove=e=>{let a=card.getBoundingClientRect();card.style.setProperty('--x',(0.5-(e.clientY-a.top)/a.height)*9+'deg');card.style.setProperty('--y',((e.clientX-a.left)/a.width-.5)*9+'deg')};card.onpointerleave=()=>card.removeAttribute('style')}
}
