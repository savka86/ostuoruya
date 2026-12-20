'use strict';
const {createHmac,createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(v).digest('hex');
const key=()=>process.env.POLZA_API_KEY?.trim();
function credential(){
 if(!key())throw Error('Missing backend credential');
 return createHmac('sha256',key()).update('ostuoruya/order-worker/v4/meyeosehtumsvsugtyuh').digest('hex')
}
module.exports={hash,key,credential};
