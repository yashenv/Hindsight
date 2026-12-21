const test=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../src/engine.cjs');
const now=Date.now();
const issues=engine({op:'demoIssues'});
function setup(){
 let s=engine({op:'seed',now}),i=0;
 return {
  get state(){return s;},
  ctx(options={}){return {now,actor:'dev',canReview:false,issue:issues[0],id:String(++i),readableSourceKeys:['OPS-31'],...options}},
  apply(cmd,options={}){s=engine({op:'apply',state:s,cmd,ctx:this.ctx(options)});return s;},
  present(options={}){return engine({op:'present',state:s,ctx:this.ctx(options)})}
 };
}
const c='export-worker';
const lead={actor:'lead',canReview:true};
const edit={type:'propose',cardId:c,question:'Is the worker picking up jobs?',keepLabel:'No jobs',altLabel:'Jobs are being picked up',body:'Inspect job errors before restarting a healthy worker.',reason:'Restarting did not help while the worker was already healthy.'};
function failAndPropose(s,options={}){
 const runId=s.apply({type:'start',mode:'live',cardId:c},options).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId,outcome:'did-not-help'},options);
 return s.apply({...edit,runId},options).proposals.at(-1).id;
}
test('live correction requires a second reviewer; old versions stay pinned; later tickets use the revision',()=>{
 const s=setup();s.apply({type:'endDemo'},lead);const id=failAndPropose(s);
 assert.equal(s.state.cards[0].versions.length,1);
 assert.throws(()=>s.apply({type:'review',id,decision:'approve'},{canReview:true}),/different reviewer/);
 assert.throws(()=>s.apply({type:'review',id,decision:'approve'},{actor:'lead'}),/Only a project reviewer/);
 s.apply({type:'review',id,decision:'approve'},lead);
 assert.equal(s.state.cards[0].versions[0].root,'restart');
 assert.equal(s.state.cards[0].versions[1].nodes[s.state.cards[0].versions[1].root].text,edit.question);
 assert.equal(s.state.runs[0].version,1);
 assert.equal(s.apply({type:'start',mode:'live',cardId:c},{issue:issues[1]}).runs.at(-1).version,2);
});
test('demo data starts in demo mode, where a reviewer can approve their own correction and it is marked self-approved',()=>{
 const s=setup();
 assert.equal(s.present().demoMode,true);
 const id=failAndPropose(s,lead);
 s.apply({type:'review',id,decision:'approve'},lead);
 const p=s.state.proposals.find(x=>x.id===id);
 assert.equal(p.status,'approved');
 assert.equal(p.selfApproved,true);
 assert.equal(s.state.cards[0].versions.length,2);
 assert.equal(s.present(lead).proposals.find(x=>x.id===id).selfApproved,true);
});
test('demo mode still requires review permission',()=>{
 const s=setup(),id=failAndPropose(s);
 assert.throws(()=>s.apply({type:'review',id,decision:'approve'}),/Only a project reviewer/);
});
test('ending demo mode restores the second-reviewer rule and needs review permission',()=>{
 const s=setup();
 assert.throws(()=>s.apply({type:'endDemo'}),/Only a project reviewer/);
 s.apply({type:'endDemo'},lead);
 assert.equal(s.present().demoMode,false);
 const id=failAndPropose(s,lead);
 assert.throws(()=>s.apply({type:'review',id,decision:'approve'},lead),/different reviewer/);
});
test('an empty workspace is not in demo mode',()=>{
 const view=engine({op:'present',state:engine({op:'empty'}),ctx:{now,actor:'dev',canReview:true,issue:issues[0],readableSourceKeys:[]}});
 assert.equal(view.demoMode,false);
});
test('one matching word is enough; tickets with no matching word and stale playbooks abstain',()=>{
 const s=setup();
 const oneWord={id:'x-1',key:'OPS-40',summary:'Export queue is slow',labels:[]};
 assert.deepEqual(s.present({issue:oneWord}).matches.map(m=>m.hits),[['export'],['export']]);
 s.apply({type:'start',mode:'live',cardId:'storage'},{issue:oneWord});
 assert.equal(s.present({issue:issues[2]}).matches.length,0);
 assert.equal(s.present({now:now+100*86400000}).matches.length,0);
 assert.throws(()=>s.apply({type:'start',mode:'live',cardId:c},{issue:issues[2]}),/does not match/);
});
test('practice is stored separately and cannot affect live timing or denominator',()=>{
 const s=setup();
 const live=s.apply({type:'start',mode:'live',cardId:c}).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId:live,outcome:'helped'},{now:now+42000});
 const practice=s.apply({type:'start',mode:'practice',cardId:c}).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId:practice,outcome:'helped'});
 const x=s.present().metrics[0];
 assert.deepEqual([x.started,x.applicable,x.helped,x.medianMs,x.practiceCompleted],[1,1,1,42000,1]);
 assert.throws(()=>s.apply({type:'start',mode:'live',cardId:c}),/already exists/);
});
test('read model hides other actors, unreadable source references, and someone else’s draft',()=>{
 const s=setup();failAndPropose(s);
 const view=s.present({actor:'peer',readableSourceKeys:[]});
 assert.equal(view.proposals.length,0);assert.equal(view.runs.length,0);
 assert.equal(JSON.stringify(view).includes('OPS-31'),true); // current issue is already verified
 s.apply({type:'review',id:s.state.proposals[0].id,decision:'approve'},lead);
 assert.equal(s.present({issue:issues[1],readableSourceKeys:[]}).cards[0].versions.at(-1).source,null);
});
test('a competing old draft cannot overwrite the published branch',()=>{
 const s=setup(),id=failAndPropose(s);
 const issue=issues[1];
 const runId=s.apply({type:'start',mode:'live',cardId:c},{issue}).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId,outcome:'did-not-help'},{issue});
 const stale=s.apply({...edit,runId},{issue}).proposals.at(-1).id;
 s.apply({type:'review',id,decision:'approve'},lead);
 assert.throws(()=>s.apply({type:'review',id:stale,decision:'approve'},lead),/The playbook changed/);
});
test('draft new playbook becomes available only after review',()=>{
 const s=setup();
 const id=s.apply({type:'newCard',title:'Clipped invoice',signals:'invoice, clipped',body:'Check the browser preview zoom.'},{issue:issues[2]}).proposals[0].id;
 assert.equal(s.present({issue:issues[2]}).matches.length,0);
 s.apply({type:'review',id,decision:'approve'},lead);
 assert.equal(s.present({issue:issues[2]}).matches[0].id,id);
});
test('a responder can step back to change an answer before recording an outcome',()=>{
 const s=setup(),id=failAndPropose(s,lead);
 s.apply({type:'review',id,decision:'approve'},lead);
 const issue=issues[1];
 const runId=s.apply({type:'start',mode:'live',cardId:c},{issue}).runs.at(-1).id;
 const run=()=>s.state.runs.find(r=>r.id===runId);
 const root=run().node;
 s.apply({type:'choose',cardId:c,runId,index:0},{issue});
 assert.equal(run().path.length,1);
 s.apply({type:'back',cardId:c,runId},{issue});
 assert.deepEqual([run().node,run().path.length],[root,0]);
 s.apply({type:'choose',cardId:c,runId,index:1},{issue});
 assert.equal(run().path[0].label,edit.altLabel);
});
test('back is refused at the first question and once an outcome is recorded',()=>{
 const s=setup();
 const runId=s.apply({type:'start',mode:'practice',cardId:'storage'}).runs.at(-1).id;
 assert.throws(()=>s.apply({type:'back',cardId:'storage',runId}),/first question/);
 s.apply({type:'choose',cardId:'storage',runId,index:1});
 s.apply({type:'finish',cardId:'storage',runId});
 assert.throws(()=>s.apply({type:'back',cardId:'storage',runId}),/already recorded/);
});
test('a correction can be suggested after a run that helped, but not after not applicable',()=>{
 const s=setup();
 const helped=s.apply({type:'start',mode:'live',cardId:c}).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId:helped,outcome:'helped'});
 s.apply({...edit,runId:helped});
 assert.equal(s.state.proposals.at(-1).status,'pending');
 const issue=issues[1];
 const na=s.apply({type:'start',mode:'live',cardId:c},{issue}).runs.at(-1).id;
 s.apply({type:'finish',cardId:c,runId:na,outcome:'not-applicable'},{issue});
 assert.throws(()=>s.apply({...edit,runId:na},{issue}),/did not fit/);
});
test('playbooks matching more words are listed first, with how many words matched',()=>{
 const s=setup();
 const view=s.present();
 assert.deepEqual(view.matches.map(m=>[m.id,m.hits.length]),[['export-worker',2],['storage',1]]);
});
test('a new playbook can be matched on a single word',()=>{
 const s=setup();
 const id=s.apply({type:'newCard',title:'Clipped invoice',signals:'invoice',body:'Check the browser preview zoom.'},{issue:issues[2]}).proposals[0].id;
 s.apply({type:'review',id,decision:'approve'},lead);
 assert.equal(s.present({issue:issues[2]}).matches[0].id,id);
});
test('a new playbook can start with an optional yes/no check that forks into two steps',()=>{
 const s=setup();
 const id=s.apply({type:'newCard',title:'Clipped invoice',signals:'invoice',body:'Check the PDF renderer page size.',
  question:'Is the text clipped only on mobile?',altBody:'Check the mobile CSS breakpoint.'},{issue:issues[2]}).proposals[0].id;
 s.apply({type:'review',id,decision:'approve'},lead);
 const v=s.state.cards.find(c=>c.id===id).versions[0],root=v.nodes[v.root];
 assert.equal(root.text,'Is the text clipped only on mobile?');
 assert.deepEqual(root.choices.map(c=>[c.label,v.nodes[c.next].text]),[['No','Check the PDF renderer page size.'],['Yes','Check the mobile CSS breakpoint.']]);
});
test('a yes/no check on a new playbook needs both the question and the Yes step',()=>{
 const s=setup(),base={type:'newCard',title:'Clipped invoice',signals:'invoice',body:'Check the PDF renderer page size.'};
 assert.throws(()=>s.apply({...base,question:'Is the text clipped only on mobile?'},{issue:issues[2]}),/altBody must be/);
 assert.throws(()=>s.apply({...base,altBody:'Check the mobile CSS breakpoint.'},{issue:issues[2]}),/question/);
});
test('a later correction forks inside the lane it was made in, leaving the other lane as it was',()=>{
 const s=setup();
 // Engineer 2 adds the first fork (version 2).
 s.apply({type:'review',id:failAndPropose(s,lead),decision:'approve'},lead);
 // Engineer 4, on another ticket, answers "Jobs are being picked up", lands on that lane's step, and it doesn't help.
 const issue=issues[1];
 const runId=s.apply({type:'start',mode:'live',cardId:c},{issue}).runs.at(-1).id;
 s.apply({type:'choose',cardId:c,runId,index:1},{issue});
 s.apply({type:'finish',cardId:c,runId,outcome:'did-not-help'},{issue});
 const id=s.apply({type:'propose',cardId:c,runId,question:'Do all failed jobs show the same error?',keepLabel:'No',altLabel:'Yes',
  body:'Roll back the last deploy of the export worker.',reason:'Every job failed with one error that started after a deploy.'},{issue}).proposals.at(-1).id;
 s.apply({type:'review',id,decision:'approve'},lead);
 const v=s.state.cards[0].versions[2],root=v.nodes[v.root];
 assert.equal(v.number,3);
 assert.equal(root.text,edit.question,'the first question stays first');
 const [keep,alt]=root.choices.map(x=>v.nodes[x.next]);
 assert.equal(keep.text,s.state.cards[0].versions[1].nodes[root.choices[0].next].text,'the other lane is untouched');
 assert.equal(alt.kind,'check');assert.equal(alt.text,'Do all failed jobs show the same error?');
 assert.deepEqual(alt.choices.map(x=>[x.label,v.nodes[x.next].text]),[['No',edit.body],['Yes','Roll back the last deploy of the export worker.']]);
});
