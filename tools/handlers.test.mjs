// Runs the real Forge handlers (panel resolver and Rovo/MCP tools) against fake Jira
// and fake storage. Needs: node --experimental-test-module-mocks
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {engine}=require('../src/engine.cjs');

const store=new Map(),defs={};
const issues={
 'MOBL-67':{id:'10067',key:'MOBL-67',fields:{project:{id:'10000'},summary:'Photo export jobs stuck at 0%',labels:['export'],status:{name:'To Do'},
  description:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Export queue frozen since morning.'}]}]},
  comment:{comments:[{body:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Restarting the worker fixed it.'}]}]}}]}}}
};
issues['10067']=issues['MOBL-67'];
const projects={MOBL:{id:'10000',key:'MOBL',name:'Mobile Dev'},PLAT:{id:'20000',key:'PLAT',name:'Platform'},SECR:{id:'30000',key:'SECR',name:'Secret'}};
const asUser=mock.fn(()=>({requestJira:async url=>{
 const m=url.match(/^\/rest\/api\/3\/issue\/([^?]+)/);
 if(m){const i=issues[m[1]];return {ok:!!i,json:async()=>i}}
 const pr=url.match(/^\/rest\/api\/3\/project\/([^?]+)/);
 if(pr){const x=projects[pr[1]];return {ok:!!x,json:async()=>x}}
 if(url.startsWith('/rest/api/3/mypermissions'))return {ok:true,json:async()=>({permissions:{ADMINISTER_PROJECTS:{havePermission:true},BROWSE_PROJECTS:{havePermission:!url.includes('projectId=30000')}}})};
 return {ok:false,json:async()=>({})};
}}));
mock.module('@forge/api',{defaultExport:{asUser},namedExports:{route:(s,...v)=>s.reduce((a,x,i)=>a+x+(i<v.length?v[i]:''),'')}});
mock.module('@forge/kvs',{namedExports:{kvs:{get:async k=>store.get(k),set:async(k,v,o)=>{if(o?.keyPolicy==='FAIL_IF_EXISTS'&&store.has(k))throw new Error('exists');store.set(k,v)}}}});
mock.module('@forge/resolver',{defaultExport:class{define(n,f){defs[n]=f}getDefinitions(){return defs}}});
store.set('hs:10000:1',engine({op:'seed',now:Date.now()}));
const app=await import('../src/index.js');
const panel=(name,payload)=>defs[name]({context:{accountId:'acct-1',extension:{issue:{id:'10067'}}},payload});

test('the panel reads the project state as the signed-in user',async()=>{
 const model=await panel('read');
 assert.equal(model.error,undefined,model.error);
 assert.equal(model.issue.key,'MOBL-67');
 assert.equal(model.matches[0].id,'export-worker');
});

test('Rovo and MCP tools take the ticket from the input or from Rovo\'s issue context',async()=>{
 const typed=await app.findPlaybooks({issueKey:'mobl-67',context:{accountId:'acct-1'}});
 assert.equal(typed.error,undefined,typed.error);
 assert.equal(typed.playbooks[0].playbook,'Exports stuck at 0%');
 assert.match(typed.playbooks[0].steps,/^Do: /);
 const fromChat=await app.findPlaybooks({context:{accountId:'acct-1',jira:{issueKey:'MOBL-67'}}});
 assert.equal(fromChat.ticket.key,'MOBL-67');
 assert.match((await app.findPlaybooks({context:{accountId:'acct-1'}})).error,/Which ticket\?/);
 assert.match((await app.findPlaybooks({issueKey:'drop table',context:{accountId:'acct-1'}})).error,/not a Jira issue key/);
 assert.match((await app.findPlaybooks({issueKey:'NOPE-1',context:{accountId:'acct-1'}})).error,/not available to your Jira account/);
});

test('the account comes from the Forge context when the payload has none',async()=>{
 const r=await app.readTicket({issueKey:'MOBL-67'},{principal:{accountId:'acct-1'}});
 assert.equal(r.error,undefined,r.error);
 assert.equal(r.description,'Export queue frozen since morning.');
 assert.deepEqual(r.comments,['Restarting the worker fixed it.']);
});

test('a drafted playbook lands in the Review queue and nothing is published',async()=>{
 const before=(await panel('read')).cards.length;
 const r=await app.draftPlaybook({issueKey:'MOBL-67',title:'Export queue frozen',matchingWords:'export, frozen',step:'Check the queue consumer is connected before restarting.',context:{accountId:'acct-1'}});
 assert.equal(r.error,undefined,r.error);
 assert.equal(r.status,'Sent for review');
 const model=await panel('read');
 assert.equal(model.cards.length,before);
 assert.equal(model.proposals.at(-1).status,'pending');
 assert.equal(model.proposals.at(-1).source,'MOBL-67');
});

test('a correction needs the caller\'s recorded outcome, then goes to review',async()=>{
 const input={issueKey:'MOBL-67',playbook:'Exports stuck at 0%',question:'Is the consumer disconnected?',yesStep:'Reconnect the queue consumer.',reason:'The worker was fine; the consumer had dropped.',context:{accountId:'acct-1'}};
 assert.match((await app.draftCorrection(input)).error,/record how it went first/);
 let m=await panel('apply',{type:'start',mode:'live',cardId:'export-worker'});
 m=await panel('apply',{type:'finish',cardId:'export-worker',runId:m.runs.at(-1).id,outcome:'did-not-help'});
 assert.match((await app.draftCorrection({...input,context:{accountId:'someone-else'}})).error,/record how it went first/);
 const r=await app.draftCorrection(input);
 assert.equal(r.error,undefined,r.error);
 assert.equal(r.newCheck,'Is the consumer disconnected?');
 assert.match(r.ifNo,/^keeps the current step: Verify there is no active job/);
});

test('a project search finds playbooks from a description, with no ticket',async()=>{
 const r=await app.searchPlaybooks({projectKey:'mobl',problem:'Photo exports: the export job is stuck',context:{accountId:'acct-1'}});
 assert.equal(r.error,undefined,r.error);
 assert.deepEqual(r.project,{key:'MOBL',name:'Mobile Dev'});
 assert.equal(r.playbooks[0].playbook,'Exports stuck at 0%');
 assert.deepEqual(r.playbooks[0].matchedWords,['export','stuck']);
 assert.match(r.playbooks[0].steps,/^Do: /);
 assert.ok(!r.otherPlaybooks.some(p=>p.playbook==='Exports stuck at 0%'));
});

test('a project search with no shared words still lists playbooks to judge by meaning',async()=>{
 const r=await app.searchPlaybooks({projectKey:'MOBL',problem:'Downloads frozen',context:{accountId:'acct-1'}});
 assert.deepEqual(r.playbooks,[]);
 assert.ok(r.otherPlaybooks.some(p=>p.playbook==='Exports stuck at 0%'));
});

test('a project search stays inside the named project and the caller\'s access',async()=>{
 const ask=x=>app.searchPlaybooks({problem:'export stuck',context:{accountId:'acct-1'},...x});
 const plat=await ask({projectKey:'PLAT'});
 assert.equal(plat.error,undefined,plat.error);
 assert.deepEqual([plat.playbooks,plat.otherPlaybooks],[[],[]]);
 assert.match((await ask({projectKey:'NOPE'})).error,/not available to your Jira account/);
 assert.match((await ask({projectKey:'SECR'})).error,/not available to your Jira account/);
 assert.match((await ask({projectKey:'MOBL-67'})).error,/not a Jira project key/);
 assert.match((await ask({})).error,/Which project\?/);
 assert.match((await ask({projectKey:'MOBL',problem:' '})).error,/Describe the problem/);
 assert.match((await app.searchPlaybooks({projectKey:'MOBL',problem:'export stuck'})).error,/signed-in/);
});

test('in Rovo a project search defaults to the open project',async()=>{
 const r=await app.searchPlaybooks({problem:'export stuck',context:{accountId:'acct-1',jira:{projectKey:'MOBL'}}});
 assert.equal(r.project.key,'MOBL');
});
