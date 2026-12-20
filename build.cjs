'use strict';
const fs=require('node:fs');
const src=fs.readFileSync('art-source.txt','utf8');
const parts=src.split('const pictures=');
const picture=JSON.parse(parts[1].split(';</script>')[0]);
const covers=[...parts[0].matchAll(/url\((data:image\/webp;base64,[A-Za-z0-9+/=]+)\)/g)].map(m=>m[1]);
if(covers.length!==6||Object.keys(picture).length!==66)throw Error('Illustrations missing');
fs.mkdirSync('dist/art',{recursive:true});
covers.forEach((v,i)=>picture['hero'+i+'.webp']=v);
for(const [name,url] of Object.entries(picture)){
 if(!/^(?:hero)?\d+\.webp$/.test(name)||!url.startsWith('data:image/webp;base64,UklGR'))throw Error('Invalid original');
 fs.writeFileSync('dist/art/'+name,Buffer.from(url.split(',')[1],'base64'))
}
for(const name of ['index.html','styles.css','geometry.js','books.js','reader.js','app.js'])fs.copyFileSync(name,'dist/'+name);
console.log('5 books, 66 original illustrations and 6 library backgrounds');
// Prepare complete, uncropped illustrations. All paid requests use these canonical files.
const {faces,layout}=require('./geometry');
const sharp=require('sharp');
async function renderScenes(){
 fs.mkdirSync('dist/scene',{recursive:true});
 for(const [book,items] of faces.entries()){
  for(const [page,face] of items.entries()){
   if(!face)continue;
   const f=layout(book,page),file=''+book+page;
   const base=sharp('dist/art/'+file+'.webp');
   const m=await base.metadata(),k=Math.ceil(Math.max(m.width/f.source,m.height/298));
   const l=Math.round(f.x*k),t=Math.round(f.y*k);
   await base.resize(f.source*k,298*k,{fit:'fill'}).extend({left:l,right:(f.w-f.source)*k-l,top:t,bottom:(f.h-298)*k-t,background:'#18223c'})
    .jpeg({quality:96,chromaSubsampling:'4:4:4'}).toFile('dist/scene/'+file+'.jpg')
  }
 }
 console.log('65 scenes with faces, one spread left intact')
}
renderScenes().catch(e=>{console.error(e.message);process.exitCode=1});
