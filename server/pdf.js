'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {PDFDocument}=require('pdf-lib');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const {edition}=require('../layout');
const root=path.join(__dirname,'..','dist','art');

// The very same layout functions draw name forms, headings and story text on screen.
// Inputs consist of validated text and a numeric book ID. Artwork is always local.
async function makeBook(order,dir=root) {
 const book=edition(order);
 const doc=await PDFDocument.create({updateMetadata:false});
 doc.setTitle('Остуоруйа');
 doc.setCreator('Остуоруйа');
 for(let i=0;i<book.count;i++){
  const raw=await fs.readFile(path.join(dir,String(order.book)+i+'.webp'));
  const img=await loadImage(raw);
  if(!img.width||!img.height||img.width*img.height>25000000)throw Error('artwork');
  const canvas=createCanvas(img.width,img.height);
  book.draw(canvas.getContext('2d'),img,i);
  const bytes=await canvas.encode('jpeg',95);
  const image=await doc.embedJpg(bytes);
  const width=i?842:420,height=595;
  doc.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
  canvas.width=1;canvas.height=1;
 }
 const file=Buffer.from(await doc.save({useObjectStreams:false}));
 const check=await PDFDocument.load(file,{updateMetadata:false});
 if(check.getPageCount()!==book.count||!check.getPages().every((p,i)=>p.getWidth()===(i?842:420)&&p.getHeight()===595))throw Error('incomplete PDF');
 return file
}
module.exports={makeBook};
