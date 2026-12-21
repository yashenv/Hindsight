import ResolverModule from '@forge/resolver';
import api,{route} from '@forge/api';
// package.json is "type": "module", so the bundler applies strict ESM interop and the
// default import is the CommonJS module object rather than its `default` class.
const Resolver=ResolverModule.default??ResolverModule;
import {kvs} from '@forge/kvs';
import {randomUUID} from 'node:crypto';
import rust from './engine.cjs';
import respond from './respond.cjs';
const {engine}=rust,{safe,fail}=respond;

const resolver=new Resolver();
async function contextFor(context){
 const issueId=context.extension?.issue?.id;
 if(!issueId||!context.accountId) throw fail('Open Hindsight from a Jira issue.');
 const res=await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=project,summary,labels`);
 if(!res.ok) throw fail('This issue is not available to your Jira account.');
 const issue=await res.json();
 const projectId=issue.fields?.project?.id;
 if(!projectId||!/^\d+$/.test(projectId)) throw fail('The Jira project could not be verified.');
 const auth=await api.asUser().requestJira(route`/rest/api/3/mypermissions?projectId=${projectId}&permissions=ADMINISTER_PROJECTS`);
 const permissions=auth.ok?await auth.json():{};
 return {key:'hs:'+projectId+':',actor:context.accountId,canReview:permissions.permissions?.ADMINISTER_PROJECTS?.havePermission===true,
  issue:{id:issue.id,key:issue.key,summary:issue.fields.summary,labels:issue.fields.labels??[]},demo:false};
}
// Each revision key is immutable. Conditional writes stop two concurrent reviewers
// from publishing conflicting edits. A coherent latest snapshot uses point reads.
async function latest(key){
 let lo=0,hi=1,current=engine({op:'empty'});
 for(let n=await kvs.get(key+hi);n;n=await kvs.get(key+hi)){lo=hi;current=n;hi*=2}
 while(hi-lo>1){
  const mid=Math.floor((hi+lo)/2), found=await kvs.get(key+mid);
  if(found){lo=mid;current=found}else hi=mid;
 }
 return {number:lo,state:current};
}
async function present(s,c){
 const visible=s.proposals.filter(p=>p.author===c.actor||c.canReview);
 const keys=[...new Set([...s.cards.map(card=>card.versions.at(-1)?.source),...visible.map(p=>p.source)])]
  .filter(k=>k&&k!==c.issue.key&&/^[A-Z][A-Z0-9_]+-\d+$/.test(k)).slice(0,15);
 const readable=new Set([c.issue.key,'Demo fixture']);
 await Promise.all(keys.map(async key=>{
  try{const r=await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=project`);if(r.ok)readable.add(key)}catch{}
 }));
 return engine({op:'present',state:s,ctx:{...c,now:Date.now(),readableSourceKeys:[...readable]}});

}
resolver.define('read',safe(async({context})=>{
 const c=await contextFor(context);return present((await latest(c.key)).state,c);
}));
resolver.define('apply',safe(async({context,payload})=>{
 const c=await contextFor(context);
 const prior=await latest(c.key);
 const updated=engine({op:'apply',state:prior.state,cmd:payload,ctx:{...c,now:Date.now(),id:randomUUID()}});
 if(Buffer.byteLength(JSON.stringify(updated))>200000||prior.number>=300)
  throw fail('This prototype reached its project history limit. Export or migrate before adding more records.');
 try{await kvs.set(c.key+(prior.number+1),updated,{keyPolicy:'FAIL_IF_EXISTS'})}
 catch(err){
  const conflict=await kvs.get(c.key+(prior.number+1));
  if(conflict) throw fail('Another responder just saved a change. Refresh and try again.');
  throw err;
 }
 return present(updated,c);
}));
export const handler=resolver.getDefinitions();
