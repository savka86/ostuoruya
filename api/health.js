module.exports = function(req,res) {
 res.setHeader('Cache-Control','no-store');
 if(req.method !== 'GET') return res.status(405).end();
 return res.status(200).json({ok:true,polzaConfigured:Boolean(process.env.POLZA_API_KEY),generationEnabled:false});
};
