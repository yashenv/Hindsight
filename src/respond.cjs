// Forge turns a thrown resolver error into a generic "error invoking the function",
// so handlers return {error} instead. Only messages written for users are shown.
const GENERIC='Hindsight could not save that. Try again.';
function fail(message){const e=new Error(message);e.userFacing=true;return e}
function safe(handler,log=console){
 return async(...args)=>{
  try{return await handler(...args)}
  catch(e){log.error(e);return {error:e&&e.userFacing?e.message:GENERIC}}
 };
}
module.exports={safe,fail,GENERIC};
