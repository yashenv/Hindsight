const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {engine}=require('../src/engine.cjs');
const root=path.resolve(process.env.MEMORY_BOX_PUBLIC || path.join(__dirname,fs.existsSync(path.join(__dirname,'../demo-out/index.html'))?'../demo-out':'../out'));
const file=path.resolve(process.env.MEMORY_BOX_DEMO_STATE||path.join(__dirname,'../.demo-state.json'));
const demoIssues=engine({op:'demoIssues'});
function load(){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;return engine({op:'seed',now:Date.now()})}}
function save(state){const tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file);}
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.txt':'text/plain'};
function reply(res,status,body){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(body))}
async function data(req){let raw='';for await(const ch of req){raw+=ch;if(raw.length>8192)throw new Error('Request too large.')}return JSON.parse(raw)}
const port=Number(process.env.PORT||3000);
const server=http.createServer(async (req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/api/memory'){
   if(req.method!=='POST')return reply(res,405,{error:'Use POST.'});
   const allowed=['http://localhost:'+port,'http://127.0.0.1:'+port];const origin=req.headers.origin;
   if(origin&&!allowed.includes(origin))return reply(res,403,{error:'Open the local demo directly.'});
   if(!req.headers['content-type']?.startsWith('application/json'))return reply(res,415,{error:'Use JSON.'});
   const body=await data(req), actor=body.role==='reviewer'?'reviewer':'responder';
   const issue=demoIssues.find(i=>i.id===body.issueId)||demoIssues[0],now=Date.now();
   const ctx={actor,issue,now,canReview:actor==='reviewer',demo:true,id:randomUUID(),readableSourceKeys:demoIssues.map(i=>i.key)};
   let state=load();
   if(body.command?.type==='reset'){state=engine({op:'seed',now});save(state)}
   else if(body.command){state=engine({op:'apply',state,ctx,cmd:body.command});save(state)}
   return reply(res,200,{...engine({op:'present',state,ctx}),demoIssues});
  }
  if(!['GET','HEAD'].includes(req.method))return reply(res,405,{error:'Use GET.'});
  const f=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return reply(res,404,{error:'Not found.'});
  res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','x-content-type-options':'nosniff'});
  if(req.method==='HEAD')res.end();else fs.createReadStream(f).pipe(res);
 }catch(err){reply(res,400,{error:err instanceof Error?err.message:'Something failed.'})}
});
server.listen(port,'127.0.0.1',()=>console.log('Memory Box demo: http://127.0.0.1:'+port));
