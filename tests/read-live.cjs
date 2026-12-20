// Optional GET-only readiness check. Never expose a balance, a secret or a customer record.
const pay=require('../lib/yookassa'),ai=require('../lib/polza');
const {authorized}=require('../lib/store');
async function readiness(){
 if(!process.env.POLZA_API_KEY)throw Error('Missing configuration');
 const report={database:await authorized(),shop:await pay.enabled(),illustrations:await ai.balance()>=0};
 console.log(report)
}
if(require.main===module)readiness().catch(()=>{console.error('Readiness check unavailable');process.exitCode=1});
