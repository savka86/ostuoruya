'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
test('foreign preview cannot start an order, access the database or export a photo',async()=>{
 global.fetch=async()=>assert.fail('network disabled');
 for(const route of ['orders','webhook','worker','status','page','studio','generate','health']){
  const res={setHeader(){},status(code){this.code=code;return this},end(){},json(v){this.v=v}};
  await require('../api/'+route)({method:'POST'},res);
  if(route==='health')assert.deepEqual(res.v,{version:'5.0',books:[0,1,2,4],price:500,mode:'preview',checkout:false,photos:false});
  else assert.equal(res.code,410)
 }
});
