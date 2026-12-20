const {faces,layout}=require('../geometry');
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
 return {prompt,aspect_ratio:frame.aspect,output_format:'jpeg',images:[p.scene,p.portrait].map(data=>({type:'url',data}))}
}
module.exports={request};
