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
