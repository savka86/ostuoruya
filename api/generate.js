/* No public generation endpoint. Only a verified, paid order can create a job. */
module.exports=async function(req,res){res.status(410).end()};
