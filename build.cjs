'use strict';
const fs=require('node:fs');
const {ids,allowed,edition}=require('./layout.js');
const src=fs.readFileSync('art-source.txt','utf8');
const parts=src.split('const pictures=');
const picture=JSON.parse(parts[1].split(';</script>')[0]);
const covers=[...parts[0].matchAll(/url\((data:image\/webp;base64,[A-Za-z0-9+/=]+)\)/g)].map(m=>m[1]);
if(covers.length!==6||Object.keys(picture).length!==66)throw Error('Illustrations missing');
fs.rmSync('dist',{recursive:true,force:true});
fs.mkdirSync('dist/art',{recursive:true});
covers.forEach((v,i)=>{if(!i||allowed(i-1))picture['hero'+i+'.webp']=v});
let pages=0;
for(const [name,url] of Object.entries(picture)){
 if(!/^(?:hero)?\d+\.webp$/.test(name)||!url.startsWith('data:image/webp;base64,UklGR'))throw Error('Invalid original');
 if(name.startsWith('3'))continue;
 fs.writeFileSync('dist/art/'+name,Buffer.from(url.split(',')[1],'base64'));
 if(!name.startsWith('hero'))pages++
}
for(const book of ids){
 for(let i=0;i<edition({book}).count;i++)fs.accessSync('dist/art/'+book+i+'.webp');
}
if(pages!==37)throw Error('Incomplete collection');
for(const name of ['index.html','styles.css','books.js','layout.js','reader.js','app.js','legal.css','offer.html','privacy.html','consent.html'])fs.copyFileSync(name,'dist/'+name);
console.log('4 books, 37 pages including covers, 5 backgrounds');
