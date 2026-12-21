import Head from 'next/head';
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import type {Card,Command,Model,Run,Version} from '../src/types';
const forge=process.env.NEXT_PUBLIC_HINDSIGHT_FORGE==='1';
type Role='responder'|'reviewer';
type Tab='ticket'|'library'|'review'|'outcomes';
const names:Record<Tab,string>={ticket:'This ticket',library:'Playbooks',review:'Review',outcomes:'Outcomes'};
const labels:Record<string,string>={helped:'Helped mitigate','did-not-help':'Didn’t help','not-applicable':'Not applicable',practiced:'Practice finished'};
const hints:Record<string,string>={helped:'The step fixed or contained the issue.','did-not-help':'Right kind of issue, but this step didn’t fix it. You can propose a better step.','not-applicable':'This playbook doesn’t fit this ticket. It won’t count for or against it.'};
const day=(ms?:number)=>ms?new Date(ms).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
const newest=(c:Card)=>c.versions[c.versions.length-1];
const elapsed=(n:number|null)=>n==null?'—':n<1000?'<1 s':n<60000?Math.round(n/1000)+' s':(n/60000).toFixed(1)+' min';
const old=(c:Card)=>Date.now()-c.lastReviewed>90*86400000;
async function request(issueId:string,role:Role,command?:Command):Promise<Model> {
 if(forge){
  const {invoke}=await import('@forge/bridge');
  const raw=await (command?invoke<Model|{error:string}>('apply',command):invoke<Model|{error:string}>('read'));
  const result:any=raw&&'body' in (raw as object)&&!('issue' in raw)?(raw as any).body:raw;
  if(result&&typeof result.error==='string')throw new Error(result.error);
  return result as Model;
 }
 const res=await fetch('./api/memory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({issueId,role,command})});
 const payload=await res.json();
 if(!res.ok)throw new Error(payload.error||'Hindsight could not load.');
 return payload;
}
// [name, label, placeholder, min length, max length, multi-line]; limits match the engine.
type Field=[string,string,string,number,number,boolean];
const first:Field[]=[
 ['title','Playbook name','Exports stall at 0%',4,110,false],
 ['signals','Matching words (comma-separated; any one of them suggests this playbook)','export, stuck',3,150,false],
 ['body','First safe step','Check whether jobs are being picked up…',8,540,true],
];
const phrase=(x:string)=>x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
function ProposalForm({run,current,improve,cards=[],onSave,onCancel,busy}:{run?:Run;current?:string;improve?:boolean;cards?:Card[];onSave:(c:Command)=>void;onCancel:()=>void;busy:boolean}){
 const [keep,setKeep]=useState('No'),[alt,setAlt]=useState('Yes'),[words,setWords]=useState('');
 // Warn, without blocking, when a new playbook reuses another playbook's matching words.
 const typed=new Set(words.split(',').map(phrase).filter(Boolean));
 const similar=run?[]:cards.map(c=>({c,shared:c.signals.filter(x=>typed.has(phrase(x)))})).filter(x=>x.shared.length);
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const values=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,String(v)]));
  onSave(run?{...values,type:'propose',cardId:run.cardId,runId:run.id}:{...values,type:'newCard'});
 }
 const field=([key,name,placeholder,minLength,maxLength,long]:Field)=><label key={key}>{name}
  {long?<textarea name={key} placeholder={placeholder} minLength={minLength} maxLength={maxLength} rows={3} required/>:<input name={key} placeholder={placeholder} minLength={minLength} maxLength={maxLength} required/>}
 </label>;
 return <form className="proposal" onSubmit={submit} onInput={e=>{const t=e.target as HTMLInputElement;if(t.name==='signals')setWords(t.value)}}>
  <h3>{run?(improve?'Suggest an improvement':'Add a check before this step'):'Propose a playbook'}</h3>
  <p className="muted">{run?'Add a yes/no check before the current step. A reviewer approves it before anyone sees it. ':''}Don’t paste customer details, credentials, or restricted ticket content.</p>
  {run?<>
   {field(['question','A yes/no question to check first','What was different about this ticket? Ask it as yes/no.',5,185,false])}
   {field(['body','If the answer is “'+alt+'”, do this instead','The step that worked, or what to try instead…',8,540,true])}
   {current&&<p className="caption">If “{keep}”, the current step stays: {current}</p>}
   {field(['reason','What did this ticket tell you?','The current step didn’t fit because…',8,340,true])}
   <details className="rename"><summary>Rename the answers (optional)</summary>
    <label>Answer that keeps the current step<input name="keepLabel" value={keep} onChange={e=>setKeep(e.target.value)} minLength={1} maxLength={68} required/></label>
    <label>Answer that uses your new step<input name="altLabel" value={alt} onChange={e=>setAlt(e.target.value)} minLength={1} maxLength={68} required/></label>
   </details>
  </>:<>
   {first.map(field)}
   {similar.length>0&&<div className="quiet warn" role="status"><p><strong>Similar playbooks already use these words:</strong> {similar.map(x=>'“'+x.c.title+'” ('+x.shared.join(', ')+')').join('; ')}.</p>
    <p>If it’s the same problem, open that playbook on a matching ticket and propose a correction instead.</p></div>}
   <details className="rename"><summary>Add a yes/no check (optional)</summary>
    <p className="caption">Only if you already know the fix depends on something. “No” uses the first safe step above.</p>
    <label>Yes/no question<input name="question" placeholder="Is the text clipped only on mobile?" minLength={5} maxLength={185}/></label>
    <label>If “Yes”, do this instead<textarea name="altBody" placeholder="Check the mobile CSS breakpoint." minLength={8} maxLength={540} rows={3}/></label>
   </details>
  </>}
  <div className="actions"><button className="primary" type="submit" disabled={busy}>Send for review</button><button type="button" className="plain" onClick={onCancel}>Cancel</button></div>
 </form>;
}
// The playbook as a decision tree: each check lists its answers, each answer leads on.
function Flow({v,path=[],at}:{v:Version;path?:Run['path'];at?:string}){
 const taken=new Set(path.map(p=>p.node+'>'+p.label)),seen=new Set<string>();
 function step(id:string):ReactNode{
  const s=v.nodes[id];if(!s||seen.has(id))return null;seen.add(id);
  const here=id===at?' here':'';
  if(s.kind!=='check')return <div className={'flow-step'+here}><span className="tag">Do</span><span>{s.text}</span></div>;
  return <div className={'flow-check'+here}><p className="flow-q"><span className="tag">Check</span><span>{s.text}</span></p>
   <ul className="branches">{s.choices?.map(c=><li key={c.label} className={taken.has(id+'>'+c.label)?'taken':undefined}><span className="answer">{c.label}</span>{step(c.next)}</li>)}</ul></div>;
 }
 return <div className="flow" role="group" aria-label={'Version '+v.number+' steps'}>{step(v.root)}</div>;
}
function added(prev:Version|undefined,v:Version){
 if(!prev)return 'First version';
 const q=Object.values(v.nodes).find(n=>n.kind==='check'&&!prev.nodes[n.id]);
 return q?'Added check: '+q.text:'Guidance updated';
}
export default function Hindsight(){
 const [model,setModel]=useState<Model>();
 const [issue,setIssue]=useState('demo-31'),[role,setRole]=useState<Role>('responder');
 const [tab,setTab]=useState<Tab>('ticket'),[card,setCard]=useState<string>(),[active,setActive]=useState<string>();
 const [draft,setDraft]=useState(false),[history,setHistory]=useState(false),[busy,setBusy]=useState(false);
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[coach,setCoach]=useState('');
 const lock=useRef(false);
 useEffect(()=>{let aborted=false;request(issue,role).then(x=>{if(!aborted){setModel(x);setError('');}}).catch(e=>{if(!aborted)setError(String(e.message));});return ()=>{aborted=true}},[issue,role]);
 const selected=model?.cards.find(c=>c.id===card);
 const run=model?.runs.find(r=>r.id===active);
 function clear(){setCard(undefined);setActive(undefined);setDraft(false);setCoach('');setNotice('');setError('');}
 function navigate(dest:Tab){clear();setTab(dest);}
 async function perform(command:Command,message:string,after?:(m:Model)=>void){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{const x=await request(issue,role,command);setModel(x);setNotice(message);after?.(x)}
  catch(e){setNotice('');setError(e instanceof Error?e.message:'Failed to save.')}
  finally{lock.current=false;setBusy(false)}
 }
 function open(c:Card){clear();setCard(c.id)}
 function start(c:Card,mode:Run['mode']){
  const found=model?.runs.findLast(r=>r.cardId===c.id&&r.version===newest(c).number&&r.mode===mode&&(mode==='live'||!r.final));
  if(found){setActive(found.id);if(found.final&&mode==='live')setNotice('This ticket already has a result for version '+found.version+'.');return;}
  void perform({type:'start',cardId:c.id,mode},mode==='live'?'Live guidance started.':'Practice started. Nothing runs on your systems.',
   m=>setActive(m.runs.findLast(r=>r.cardId===c.id&&r.mode===mode)?.id));
 }
 function renderCard(c:Card,match?:string[],best=true){
  const v=newest(c);
  return <article className="guide" key={c.id}>
   <header className="row"><h3>{c.title}</h3><span className="badge">{old(c)?'Review overdue':'Version '+v.number}</span></header>
   <p className="caption">{match?'Matched '+match.length+' of '+c.signals.length+' words: ':'Matching words: '}{(match??c.signals).join(', ')}</p>
   <p className="lead">{v.nodes[v.root].text}</p>
   <div className="actions"><button className={best?'primary':'secondary'} onClick={()=>open(c)}>{match?'Open guidance':'Open playbook'}</button></div>
  </article>;
 }
 function runView(c:Card,r:Run){
  const v=c.versions.find(v=>v.number===r.version)!;const step=v.nodes[r.node],practice=r.mode==='practice';
  const cmd=(type:string,more:Record<string,string|number>={})=>({type,cardId:c.id,runId:r.id,...more});
  const outcome=(x:string)=>perform(cmd('finish',{outcome:x}),'Outcome recorded.');
  const pending=model?.proposals.some(p=>p.runId===r.id&&p.status==='pending');
  const latest=v.number===newest(c).number,correctable=r.final==='did-not-help'||r.final==='helped';
  return <article className="run-block">
   <p className="caption">{practice?'Practice run':'Live guidance'}, version {v.number}</p>
   {r.path.length>0&&<ol className="path" aria-label="Your answers so far">{r.path.map((x,i)=><li key={i}><span className="muted">{v.nodes[x.node]?.text}</span> <strong>{x.label}</strong></li>)}</ol>}
   {!r.final&&r.path.length>0&&<div><button className="plain" disabled={busy} onClick={()=>void perform(cmd('back'),'Answer cleared. Choose again.')}>Change answer</button></div>}
   {r.final?<>
    {practice?<><h3>Practice finished</h3><p className="muted">Practice is counted separately from live outcomes.</p></>:
     <><h3>You recorded “{labels[r.final]}” for {model?.issue.key} on version {v.number}.</h3>
     <p className="muted">Each ticket keeps one result per playbook version, so Outcomes can’t count the same ticket twice.</p></>}
    {!practice&&r.final==='not-applicable'&&<p className="muted">It doesn’t count for or against this playbook.</p>}
    {!practice&&correctable&&(!latest?<p className="muted">This playbook has a newer version since this run.</p>:
     pending?<p className="quiet">{model?.demoMode&&model.canReview?'Waiting for review. Demo mode is on, so you can approve it yourself in Review.':'Waiting for a second person to review.'}</p>:
     draft?<ProposalForm run={r} current={step?.text} improve={r.final==='helped'} onSave={x=>void perform(x,'Sent for review. Published guidance is unchanged until it’s approved.',()=>setDraft(false))} onCancel={()=>setDraft(false)} busy={busy}/>:
     <div><button className={r.final==='did-not-help'?'primary':'secondary'} onClick={()=>setDraft(true)}>{r.final==='did-not-help'?'Propose a correction':'Suggest an improvement'}</button></div>)}
   </>:<>
   <p className="step-kind">{step.kind==='check'?'Check':'Do this'}</p><h3>{step.text}</h3>
   {step.kind==='check'?<>
    {practice&&<p className="muted">In this drill, the answer is “{step.choices?.at(-1)?.label}”. Pick the matching finding.</p>}
    <div className="actions answers">{step.choices?.map((choice,index)=><button key={choice.next} disabled={busy} className="secondary" onClick={()=>{
     if(practice&&index!==step.choices!.length-1){setCoach('That finding isn’t supported by the observation. Try again.');return}
     setCoach('');void perform(cmd('choose',{index}),'Finding recorded.');
    }}>{choice.label}</button>)}</div>
    {coach&&<p role="status" className="quiet warn">{coach}</p>}
    {!practice&&<p className="caption"><button className="plain inline" disabled={busy} aria-describedby={'hint-na-'+r.id} onClick={()=>void outcome('not-applicable')}>Not applicable</button> <span id={'hint-na-'+r.id}>{hints['not-applicable']}</span></p>}
   </>:practice?<div><button className="primary" disabled={busy} onClick={()=>void perform(cmd('finish'),'Practice finished.')}>Finish practice</button></div>:
   <><p className="muted">How did it go? Hindsight doesn’t run anything; you record what happened.</p>
    <div className="outcomes">{['helped','did-not-help','not-applicable'].map(x=><div key={x} className="outcome">
     <button disabled={busy} className={x==='helped'?'primary':'secondary'} aria-describedby={'hint-'+x+'-'+r.id} onClick={()=>void outcome(x)}>{labels[x]}</button>
     <p className="caption" id={'hint-'+x+'-'+r.id}>{hints[x]}</p></div>)}</div></>}
   </>}
   {!practice&&<details className="whole"><summary>See the whole playbook</summary><Flow v={v} path={r.path} at={r.final?undefined:r.node}/></details>}
  </article>;
 }
 function details(c:Card){
  if(run)return runView(c,run);
  const v=newest(c);
  const mine=model?.runs.findLast(r=>r.cardId===c.id&&r.version===v.number&&r.mode==='live');
  const metric=(n:number)=>model?.metrics.find(m=>m.cardId===c.id&&m.version===n);
  return <article className="guide">
   <header className="row"><h3>{c.title}</h3><span className="badge">Version {v.number}</span></header>
   {v.note&&<p className="quiet">Latest change: {v.note}{v.source?' (from '+v.source+')':''}</p>}
   <h4>How it branches</h4>
   <Flow v={v}/>
   {old(c)?<p className="quiet warn">Review overdue. This guidance will not appear on new tickets.</p>:
    <div className="actions">
     {model?.matches.some(m=>m.id===c.id)&&<button disabled={busy} className="primary" onClick={()=>start(c,'live')}>{mine?.final?'View your result':mine?'Continue live guidance':'Start live guidance'}</button>}
     <button disabled={busy} className="secondary" onClick={()=>start(c,'practice')}>Practise this playbook</button>
    </div>}
   <h4>Version history</h4>
   <ol className="history">{[...c.versions].reverse().map(x=>{const m=metric(x.number),i=c.versions.indexOf(x);return <li key={x.number}>
    <p><strong>Version {x.number}</strong> <span className="caption">{[day(x.at),x.source&&x.source!=='Demo fixture'?'from '+x.source:x.source].filter(Boolean).join(', ')}</span></p>
    <p>{added(c.versions[i-1],x)}</p>
    {x.note&&<p className="muted">Why: {x.note}</p>}
    <p className="caption">{m&&m.applicable?'Helped '+m.helped+' of '+m.applicable+' live reports':'No live reports yet'}</p>
   </li>})}</ol>
  </article>;
 }
 return <>
  <Head><title>Hindsight</title><meta name="description" content="Review, practise, and improve Jira incident guidance."/></Head>
  <main id="app">
   <header className="brand"><span className="mark" aria-hidden="true">H</span><h1>Hindsight</h1><span className="context">{forge?'Jira project':'Fictional demo'}</span></header>
   {model?.demo&&<aside className="demo-bar" aria-label="Demo controls">
    <label>Ticket<select aria-label="Demo ticket" value={issue} disabled={busy} onChange={e=>{setIssue(e.target.value);navigate('ticket')}}>{model.demoIssues?.map(i=><option key={i.id} value={i.id}>{i.key} · {i.summary}</option>)}</select></label>
    <label>Role<select aria-label="Demo role" value={role} disabled={busy} onChange={e=>{setRole(e.target.value as Role);setActive(undefined);setDraft(false)}}><option value="responder">Responder</option><option value="reviewer">Reviewer</option></select></label>
    <button className="plain" disabled={busy} onClick={()=>void perform({type:'reset'},'Demo reset.',()=>navigate('ticket'))}>Reset demo</button>
   </aside>}
   {model&&<nav aria-label="Hindsight views">{(Object.keys(names) as Tab[]).map(k=><button key={k} disabled={busy} aria-current={k===tab?'page':undefined} onClick={()=>navigate(k)}>{names[k]}{k==='review'&&model.proposals.some(q=>q.status==='pending')&&<span className="count" aria-hidden="true">{model.proposals.filter(q=>q.status==='pending').length}</span>}</button>)}</nav>}
   <div className="announcements" aria-live="polite">{notice&&<p className="notice">{notice}</p>}{error&&<p role="alert" className="error">{error} <button className="plain" onClick={()=>void request(issue,role).then(m=>{setModel(m);setError('')}).catch(()=>{})}>Refresh</button></p>}</div>
   {!model&&!error&&<p role="status">Loading playbooks…</p>}
   {model&&tab==='ticket'&&<section className="section"><p className="issue-key">{model.issue.key}</p><h2>{model.issue.summary}</h2>
    {selected?<><button className="plain back" onClick={clear}>Back to suggestions</button>{details(selected)}</>:<>
     <p className="muted">Suggested from this ticket’s summary and labels. Check the evidence before acting.</p>
     {model.matches.length?model.matches.map((m,i)=>{const c=model.cards.find(x=>x.id===m.id);return c?renderCard(c,m.hits,i===0):null}):<div className="empty"><h3>No approved match</h3><p>Check the actual evidence, or draft guidance once the incident is understood.</p></div>}
     <button className="plain" onClick={()=>setDraft(!draft)}>Propose guidance from this ticket</button>
     {draft&&<ProposalForm cards={model.cards} busy={busy} onCancel={()=>setDraft(false)} onSave={x=>void perform(x,'Sent for review.',()=>setDraft(false))}/>}
    </>}
   </section>}
   {model&&tab==='library'&&<section className="section"><h2>Playbook library</h2><p className="muted">Live tickets and practice use the same approved version.</p>
    {selected?<><button className="plain back" onClick={clear}>Back to library</button>{details(selected)}</>:model.cards.length?model.cards.map(c=>renderCard(c)):
    <><p className="quiet">No playbooks yet. Propose one from a ticket.</p>{model.canReview&&<button className="secondary" disabled={busy} onClick={()=>void perform({type:'seed'},'Fictional fixtures added.')}>Load fictional demo playbooks</button>}</>}
   </section>}
   {model&&tab==='review'&&<section className="section"><h2>Review queue</h2><p className="muted">A second person with review access must approve a change before it goes live.</p>
    {model.demoMode&&<div className="demo-note" role="note"><p><strong>Demo mode is on.</strong> You can approve your own corrections, so one person can try the whole loop. Real projects need a second reviewer.</p>
     {model.canReview&&<button className="plain" disabled={busy} onClick={()=>void perform({type:'endDemo'},'Demo mode is off. Changes now need a second reviewer.')}>Turn off demo mode</button>}</div>}
    <button className="plain" onClick={()=>setHistory(!history)}>{history?'Show pending only':'Show review history'}</button>
    {!model.proposals.some(q=>history||q.status==='pending')&&<p className="quiet">Nothing pending.</p>}
    {model.proposals.filter(q=>history||q.status==='pending').map(q=><article className="guide" key={q.id}>
     <header className="row"><h3>{q.title??model.cards.find(c=>c.id===q.cardId)?.title??'Correction'}</h3><span className="badge">{q.selfApproved?'Approved (demo self-review)':q.status[0].toUpperCase()+q.status.slice(1)}</span></header>
     {q.source&&<p className="caption">Source: {q.source}</p>}
     {q.kind==='branch'?<>{(()=>{const c=model.cards.find(c=>c.id===q.cardId),base=c?.versions.find(v=>v.number===q.baseVersion),cur=q.node?base?.nodes[q.node]?.text:undefined;
      // Say where the new check goes: at the start, or after which answer.
      const parent=base&&q.node&&base.root!==q.node?Object.values(base.nodes).flatMap(n=>(n.choices??[]).filter(x=>x.next===q.node).map(x=>({q:n.text,a:x.label})))[0]:undefined;
      return <><p className="caption">{parent?'Placed after “'+parent.q+'” → '+parent.a:'Placed at the start of the playbook'}</p><div className="flow"><div className="flow-check"><p className="flow-q"><span className="tag">New check</span><span>{q.question}</span></p><ul className="branches">
       <li><span className="answer">{q.keepLabel}</span><div className="flow-step"><span className="tag">Keep</span><span>{cur??'The current step.'}</span></div></li>
       <li className="taken"><span className="answer">{q.altLabel}</span><div className="flow-step"><span className="tag">New</span><span>{q.body}</span></div></li></ul></div></div></>})()}
      <p className="quiet">Evidence: {q.reason}</p></>:<><p className="caption">Matching words: {q.signals?.join(', ')}</p>
      {q.question?<div className="flow"><div className="flow-check"><p className="flow-q"><span className="tag">Check</span><span>{q.question}</span></p><ul className="branches">
       <li><span className="answer">No</span><div className="flow-step"><span className="tag">Do</span><span>{q.body}</span></div></li>
       <li><span className="answer">Yes</span><div className="flow-step"><span className="tag">Do</span><span>{q.altBody}</span></div></li></ul></div></div>:<p>{q.body}</p>}</>}
     {q.status==='pending'&&model.canReview&&(!q.mine||model.demoMode)&&<div className="actions"><button className="primary" disabled={busy} onClick={()=>void perform({type:'review',decision:'approve',id:q.id},'Published a new version. Subsequent runs will use it.')}>Approve and publish</button><button className="secondary" disabled={busy} onClick={()=>void perform({type:'review',decision:'reject',id:q.id},'Proposal rejected.')}>Reject</button></div>}
    </article>)}
   </section>}
   {model&&tab==='outcomes'&&<section className="section"><h2>Outcome evidence</h2><p className="muted">Compare versions, not people. All live outcomes are self-reported; practice stays separate.</p>
    {!model.metrics.length&&<p className="quiet">Record a live outcome to start collecting evidence.</p>}
    {model.metrics.map(m=><article className="guide metric" key={m.cardId+':'+m.version}><header className="row"><h3>{m.title}</h3><span className="badge">Version {m.version}</span></header>
      <dl className="metric-list">
       <div><dt>Helped / applicable reports</dt><dd>{m.applicable?m.helped+' / '+m.applicable:'No reports yet'}</dd></div>
       <div><dt>Outcome coverage</dt><dd>{m.reported} / {m.started} live runs</dd></div>
       <div><dt>Not applicable</dt><dd>{m.notApplicable} reported</dd></div>
       <div><dt>Median guided time</dt><dd>{elapsed(m.medianMs)}</dd></div>
       <div><dt>Practice finished</dt><dd>{m.practiceCompleted} / {m.practiceStarted} runs</dd></div>
      </dl>{m.applicable>0&&m.applicable<5&&<p className="quiet">Small sample; not evidence of a measured improvement.</p>}
    </article>)}
    <p className="caption">Guided time runs from Start to “Helped mitigate.” It is not overall resolution time.</p>
   </section>}
  </main>
 </>;
}
