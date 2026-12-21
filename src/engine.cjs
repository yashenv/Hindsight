const encoded=require('./engine-bytes.cjs');
const {fail}=require('./respond.cjs');
const mod=new WebAssembly.Module(Buffer.from(encoded,'base64'));
const w=new WebAssembly.Instance(mod).exports;
function engine(request){
 const buf=Buffer.from(JSON.stringify(request),'utf8');
 if(!buf.length||buf.length>500000)throw fail('Hindsight input is too large.');
 const ptr=w.reserve(buf.length);
 let out=0,len=0;
 try{
  new Uint8Array(w.memory.buffer,ptr,buf.length).set(buf);
  const packed=w.execute(ptr,buf.length);
  out=Number(packed&0xffffffffn);len=Number(packed>>32n);
  const x=JSON.parse(Buffer.from(w.memory.buffer,out,len).toString('utf8'));
  if(!x.ok)throw fail(x.error);
  return x.value;
 }finally{if(len)w.release(out,len);w.release(ptr,buf.length)}
}
module.exports={engine};
