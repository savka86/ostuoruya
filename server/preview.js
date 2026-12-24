'use strict';
// Static preview cannot create orders or send emails.
require('./http').web().listen(8080,'127.0.0.1',()=>console.log('http://127.0.0.1:8080'));
