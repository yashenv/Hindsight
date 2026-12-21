// Logic shared by the Rovo agent and the MCP server. Kept free of Forge APIs so it
// can be tested against the real engine. Tools only read or propose: publishing
// still needs a reviewer in the Jira panel.
const {fail}=require('./respond.cjs');

const phrase=x=>String(x??'').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
const words=x=>String(x??'').split(',').map(w=>w.trim()).filter(Boolean);
const current=card=>card.versions.at(-1);

function treeText(version){
 const seen=new Set();
 const walk=(id,depth)=>{
  const node=version.nodes[id];if(!node||seen.has(id))return [];seen.add(id);
  const pad='  '.repeat(depth);
  if(node.kind!=='check')return [pad+'Do: '+node.text];
  const lines=[pad+'Check: '+node.text];
  for(const c of node.choices??[]){
   const [first,...rest]=walk(c.next,depth+1);
   if(first)lines.push(pad+'  If "'+c.label+'": '+first.trimStart(),...rest);
  }
  return lines;
 };
 return walk(version.root,0).join('\n');
}

function findCard(cards,ref){
 const want=String(ref??'').trim();
 const byId=cards.find(c=>c.id===want);if(byId)return byId;
 const p=phrase(want);
 const exact=cards.filter(c=>phrase(c.title)===p);if(exact.length===1)return exact[0];
 const partial=cards.filter(c=>p&&phrase(c.title).includes(p));
 if(partial.length===1)return partial[0];
 const names=(partial.length?partial:cards).map(c=>c.title).join('; ');
 if(partial.length>1)throw fail('More than one playbook matches "'+want+'": '+names+'. Use the full title.');
 throw fail('No playbook is called "'+want+'". Playbooks: '+(names||'none yet')+'.');
}

function playbookCommand({title,matchingWords,step,question,yesStep}){
 const cmd={type:'newCard',title,signals:matchingWords,body:step};
 const q=String(question??'').trim(),y=String(yesStep??'').trim();
 if(q||y){
  if(!q||!y)throw fail('An optional yes/no check needs both the question and the step for "Yes". Leave both out if you only know one case.');
  cmd.question=q;cmd.altBody=y;
 }
 return cmd;
}

function correctionCommand(state,{actor,issueId,card,question,yesStep,reason,keepLabel,altLabel}){
 const version=current(card).number;
 const run=[...state.runs].reverse().find(r=>r.actor===actor&&r.issueId===issueId&&r.cardId===card.id&&r.mode==='live'&&r.final&&r.version===version);
 if(!run)throw fail('Run this playbook on this ticket in the Hindsight panel and record how it went first ("Didn’t help" or "Helped"). A correction attaches to the step you ended on.');
 if(run.final==='not-applicable')throw fail('You marked this playbook as not applicable here, so there is nothing to correct. Propose a new playbook instead.');
 return {type:'propose',cardId:card.id,runId:run.id,question,keepLabel:keepLabel||'No',altLabel:altLabel||'Yes',body:yesStep,reason};
}

function similar(cards,{title,matchingWords}){
 const want=new Set(words(matchingWords).map(phrase));
 const titleWords=new Set(phrase(title).split(' ').filter(w=>w.length>2));
 return cards.map(c=>{
  const v=current(c);
  const sharedWords=c.signals.filter(s=>want.has(phrase(s)));
  const titleOverlap=phrase(c.title).split(' ').filter(w=>titleWords.has(w)).length;
  return {id:c.id,title:c.title,version:v.number,matchingWords:c.signals,sharedWords,firstStep:v.nodes[v.root]?.text??'',steps:treeText(v),score:sharedWords.length*2+titleOverlap};
 }).sort((a,b)=>b.score-a.score).slice(0,20).map(({score,...x})=>x);
}

function adfText(node){
 const out=[];
 const walk=n=>{
  if(!n)return;
  if(n.type==='text'&&n.text)out.push(n.text);
  (n.content??[]).forEach(walk);
  if(['paragraph','heading','listItem','codeBlock','blockquote'].includes(n.type))out.push('\n');
 };
 walk(node);
 return out.join('').replace(/\n+/g,'\n').trim().slice(0,4000);
}

function ticketRuns(state,{actor,issueId}){
 return state.runs.filter(r=>r.actor===actor&&r.issueId===issueId&&r.mode==='live').map(r=>{
  const card=state.cards.find(c=>c.id===r.cardId),v=card?.versions.find(x=>x.number===r.version);
  return {playbook:card?.title??'Removed playbook',version:r.version,
   answers:(r.path??[]).map(p=>({question:v?.nodes[p.node]?.text??'',answer:p.label})),outcome:r.final??'in progress'};
 });
}

module.exports={treeText,findCard,playbookCommand,correctionCommand,similar,adfText,ticketRuns,words};
