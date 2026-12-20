const fs=require('node:fs');
fs.rmSync('demo-out',{recursive:true,force:true});
fs.cpSync('out','demo-out',{recursive:true});
