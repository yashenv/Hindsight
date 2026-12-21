import ResolverModule from '@forge/resolver';
import api,{route} from '@forge/api';
// package.json is "type": "module", so the bundler applies strict ESM interop and the
// default import is the CommonJS module object rather than its `default` class.
const Resolver=ResolverModule.default??ResolverModule;
import {kvs} from '@forge/kvs';
import {randomUUID} from 'node:crypto';
import rust from './engine.cjs';
import respond from './respond.cjs';
import tools from './tools-core.cjs';
const {engine}=rust,{safe,fail}=respond;

const resolver=new Resolver();
async function contextFor(context){
 const issueId=context.extension?.issue?.id;
 if(!issueId||!context.accountId) throw fail('Open Hindsight from a Jira issue.');
 return contextForIssue(issueId,context.accountId);
}
// Every read and write goes through the caller's own Jira permissions (asUser), for the
// panel, the Rovo agent and MCP clients alike.
async function contextForIssue(issueRef,accountId){
 if(!issueRef||!accountId) throw fail('Open Hindsight from a Jira issue.');
 let res;
 try{res=await api.asUser().requestJira(route`/rest/api/3/issue/${issueRef}?fields=project,summary,labels`)}
 catch{throw fail('Hindsight could not act as you in Jira. If you are using an MCP client, allow Hindsight under Connected apps in your Atlassian account, then try again.')}
 if(!res.ok) throw fail('Ticket '+issueRef+' is not available to your Jira account.');
 const issue=await res.json();
 const projectId=issue.fields?.project?.id;
 if(!projectId||!/^\d+$/.test(projectId)) throw fail('The Jira project could not be verified.');
 const auth=await api.asUser().requestJira(route`/rest/api/3/mypermissions?projectId=${projectId}&permissions=ADMINISTER_PROJECTS`);
 const permissions=auth.ok?await auth.json():{};
 return {key:'hs:'+projectId+':',actor:accountId,canReview:permissions.permissions?.ADMINISTER_PROJECTS?.havePermission===true,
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
async function commit(c,cmd){
 const prior=await latest(c.key);
 const updated=engine({op:'apply',state:prior.state,cmd,ctx:{...c,now:Date.now(),id:randomUUID()}});
 if(Buffer.byteLength(JSON.stringify(updated))>200000||prior.number>=300)
  throw fail('This prototype reached its project history limit. Export or migrate before adding more records.');
 try{await kvs.set(c.key+(prior.number+1),updated,{keyPolicy:'FAIL_IF_EXISTS'})}
 catch(err){
  const conflict=await kvs.get(c.key+(prior.number+1));
  if(conflict) throw fail('Another responder just saved a change. Refresh and try again.');
  throw err;
 }
 return updated;
}
resolver.define('apply',safe(async({context,payload})=>{
 const c=await contextFor(context);
 return present(await commit(c,payload),c);
}));
export const handler=resolver.getDefinitions();

// ---- Rovo agent and MCP tools. Same actions for both; they read or propose, never publish.
const ISSUE_KEY=/^[A-Z][A-Z0-9_]+-\d+$/;
function tool(run){
 return safe(async(payload,context)=>{
  const accountId=payload?.context?.accountId??context?.principal?.accountId??context?.accountId;
  const typed=String(payload?.issueKey??'').trim().toUpperCase();
  const issueRef=typed||payload?.context?.jira?.issueKey||payload?.context?.jira?.issueId;
  if(!issueRef) throw fail('Which ticket? Give a Jira issue key such as MOBL-67.');
  if(typed&&!ISSUE_KEY.test(typed)) throw fail('"'+payload.issueKey+'" is not a Jira issue key. Use one like MOBL-67.');
  const c=await contextForIssue(String(issueRef),accountId);
  const state=(await latest(c.key)).state;
  return run({payload,c,state,model:await present(state,c)});
 });
}
const versionView=(card,metrics)=>{
 const v=card.versions.at(-1),m=metrics.find(x=>x.cardId===card.id&&x.version===v.number);
 return {playbook:card.title,id:card.id,version:v.number,matchingWords:card.signals,steps:tools.treeText(v),
  outcomes:m?{helped:m.helped,applicableReports:m.applicable,notApplicable:m.notApplicable}:null};
};
const panelHint=c=>'Open '+c.issue.key+' in Jira and use the Hindsight panel to follow it step by step and record the outcome.';

export const findPlaybooks=tool(async({c,model})=>({
 ticket:{key:c.issue.key,summary:c.issue.summary},
 playbooks:model.matches.map(m=>{const card=model.cards.find(x=>x.id===m.id);return card&&{...versionView(card,model.metrics),matchedWords:m.hits}}).filter(Boolean),
 note:model.matches.length?'Best match first. '+panelHint(c):'No approved playbook matches this ticket yet. Once it is resolved, a playbook can be drafted from it.'
}));
export const getPlaybook=tool(async({payload,model})=>{
 const card=tools.findCard(model.cards,payload.playbook);
 return {...versionView(card,model.metrics),
  history:card.versions.map(v=>({version:v.number,date:v.at?new Date(v.at).toISOString().slice(0,10):null,fromTicket:v.source??'a ticket you cannot see',why:v.note??null}))};
});
export const readTicket=tool(async({c,state})=>{
 const res=await api.asUser().requestJira(route`/rest/api/3/issue/${c.issue.key}?fields=summary,description,labels,status,comment`);
 if(!res.ok) throw fail('Ticket '+c.issue.key+' is not available to your Jira account.');
 const f=(await res.json()).fields??{};
 return {key:c.issue.key,summary:f.summary,status:f.status?.name??null,labels:f.labels??[],description:tools.adfText(f.description),
  comments:(f.comment?.comments??[]).slice(-10).map(x=>tools.adfText(x.body)).filter(Boolean),
  yourHindsightRuns:tools.ticketRuns(state,{actor:c.actor,issueId:c.issue.id})};
});
export const similarPlaybooks=tool(async({payload,model})=>({
 candidates:tools.similar(model.cards,{title:payload.title,matchingWords:payload.matchingWords}),
 note:'Judge by meaning, not just shared words. If one describes the same problem, suggest a correction to it instead of a new playbook.'
}));
export const draftPlaybook=tool(async({payload,c})=>{
 const updated=await commit(c,tools.playbookCommand(payload));
 const p=updated.proposals.at(-1);
 return {status:'Sent for review',playbook:p.title,matchingWords:p.signals,step:p.body,check:p.question?{question:p.question,ifYes:p.altBody,ifNo:p.body}:null,
  next:'Nothing is published yet. A reviewer approves it in the Review tab of the Hindsight panel.'+(updated.demoMode?' Demo mode is on, so you can approve it yourself.':'')};
});
export const draftCorrection=tool(async({payload,c,state,model})=>{
 const card=tools.findCard(model.cards,payload.playbook);
 const updated=await commit(c,tools.correctionCommand(state,{actor:c.actor,issueId:c.issue.id,card,question:payload.question,yesStep:payload.yesStep,reason:payload.reason}));
 const p=updated.proposals.at(-1),v=card.versions.at(-1);
 return {status:'Sent for review',playbook:card.title,newCheck:p.question,ifYes:p.body,ifNo:'keeps the current step: '+(v.nodes[p.node]?.text??''),evidence:p.reason,
  next:'Nothing is published yet. A reviewer approves it in the Review tab of the Hindsight panel.'};
});

