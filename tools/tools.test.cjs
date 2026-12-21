const test=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../src/engine.cjs');
const core=require('../src/tools-core.cjs');
const now=Date.now();
const issues=engine({op:'demoIssues'});
let n=0;
const ctx=(o={})=>({now,actor:'dev',canReview:false,issue:issues[0],id:'t'+(++n),readableSourceKeys:['OPS-31'],...o});
const apply=(s,cmd,o)=>engine({op:'apply',state:s,cmd,ctx:ctx(o)});
const seed=()=>engine({op:'seed',now});
const lead={actor:'lead',canReview:true};

test('the playbook tree reads as nested text an agent can repeat',()=>{
 let s=seed();
 s=apply(s,{type:'start',mode:'live',cardId:'export-worker'});const run=s.runs.at(-1).id;
 s=apply(s,{type:'finish',cardId:'export-worker',runId:run,outcome:'did-not-help'});
 s=apply(s,core.correctionCommand(s,{actor:'dev',issueId:issues[0].id,card:s.cards[0],question:'Is the worker picking up jobs?',yesStep:'Inspect job errors before restarting.',reason:'The worker was healthy, so restarting did nothing.'}));
 s=apply(s,{type:'review',id:s.proposals.at(-1).id,decision:'approve'},lead);
 const text=core.treeText(s.cards[0].versions.at(-1));
 assert.match(text,/^Check: Is the worker picking up jobs\?\n  If "No": Do: Verify there is no active job/);
 assert.match(text,/\n  If "Yes": Do: Inspect job errors before restarting\.$/);
});

test('a playbook is found by id or by title, and a vague name lists the choices',()=>{
 const cards=seed().cards;
 assert.equal(core.findCard(cards,'export-worker').id,'export-worker');
 assert.equal(core.findCard(cards,'exports stuck at 0%').id,'export-worker');
 assert.throws(()=>core.findCard(cards,'export'),/More than one playbook matches "export": Exports stuck at 0%; /);
 assert.throws(()=>core.findCard(cards,'nothing like this'),/No playbook is called "nothing like this". Playbooks: /);
});

test('a drafted playbook becomes a newCard proposal, with the optional check only when both parts are given',()=>{
 assert.deepEqual(core.playbookCommand({title:'Invoice text clipped',matchingWords:'invoice, clipped',step:'Check the PDF page size.'}),
  {type:'newCard',title:'Invoice text clipped',signals:'invoice, clipped',body:'Check the PDF page size.'});
 assert.deepEqual(core.playbookCommand({title:'T',matchingWords:'w',step:'S',question:'Only on mobile?',yesStep:'Check the breakpoint.'}),
  {type:'newCard',title:'T',signals:'w',body:'S',question:'Only on mobile?',altBody:'Check the breakpoint.'});
 assert.throws(()=>core.playbookCommand({title:'T',matchingWords:'w',step:'S',question:'Only on mobile?'}),/both the question and the step for "Yes"/);
});

test('a drafted correction attaches to the caller\'s finished live run on that ticket',()=>{
 let s=seed();const card=s.cards[0];
 assert.throws(()=>core.correctionCommand(s,{actor:'dev',issueId:issues[0].id,card,question:'q?',yesStep:'s',reason:'r'}),
  /Run this playbook on this ticket in the Hindsight panel and record how it went first/);
 s=apply(s,{type:'start',mode:'live',cardId:card.id});const runId=s.runs.at(-1).id;
 assert.throws(()=>core.correctionCommand(s,{actor:'dev',issueId:issues[0].id,card,question:'q?',yesStep:'s',reason:'r'}),/record how it went first/);
 s=apply(s,{type:'finish',cardId:card.id,runId,outcome:'did-not-help'});
 assert.throws(()=>core.correctionCommand(s,{actor:'someone-else',issueId:issues[0].id,card,question:'q?',yesStep:'s',reason:'r'}),/record how it went first/);
 const cmd=core.correctionCommand(s,{actor:'dev',issueId:issues[0].id,card,question:'Is the worker picking up jobs?',yesStep:'Inspect job errors first.',reason:'Restarting a healthy worker did nothing.'});
 assert.deepEqual(cmd,{type:'propose',cardId:card.id,runId,question:'Is the worker picking up jobs?',keepLabel:'No',altLabel:'Yes',body:'Inspect job errors first.',reason:'Restarting a healthy worker did nothing.'});
 s=apply(s,cmd);
 assert.equal(s.proposals.at(-1).status,'pending');
});

test('similar playbooks are listed with shared words first so the agent can judge meaning',()=>{
 const list=core.similar(seed().cards,{title:'Export queue frozen',matchingWords:'export, stuck, frozen'});
 assert.equal(list[0].title,'Exports stuck at 0%');
 assert.deepEqual(list[0].sharedWords,['export','stuck']);
 assert.equal(typeof list[0].firstStep,'string');
 assert.ok(list.every(x=>Array.isArray(x.matchingWords)));
});

test('the ticket description in Atlassian document format becomes plain text',()=>{
 const adf={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Clipped on '},{type:'text',text:'iPhone'}]},{type:'paragraph',content:[{type:'text',text:'Only Safari.'}]}]};
 assert.equal(core.adfText(adf),'Clipped on iPhone\nOnly Safari.');
 assert.equal(core.adfText(null),'');
 assert.equal(core.adfText({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'x'.repeat(5000)}]}]}).length,4000);
});

test('a ticket\'s Hindsight history names the playbook, the answers and the outcome',()=>{
 let s=seed();const card=s.cards[0];
 s=apply(s,{type:'start',mode:'live',cardId:card.id});const runId=s.runs.at(-1).id;
 s=apply(s,{type:'finish',cardId:card.id,runId,outcome:'helped'});
 assert.deepEqual(core.ticketRuns(s,{actor:'dev',issueId:issues[0].id}),
  [{playbook:'Exports stuck at 0%',version:1,answers:[],outcome:'helped'}]);
 assert.deepEqual(core.ticketRuns(s,{actor:'someone-else',issueId:issues[0].id}),[]);
});
