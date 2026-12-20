const fs=require('node:fs');
const file='out/index.html';
const html=fs.readFileSync(file,'utf8');
fs.writeFileSync(file,html.replace(/(["'])\/_next\//g,'$1./_next/').replace(/(["'])\/icon\.svg/g,'$1./icon.svg'));
