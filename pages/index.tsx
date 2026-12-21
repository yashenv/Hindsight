import Head from 'next/head';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {Card,Command,Model,Run} from '../src/types';
const forge=process.env.NEXT_PUBLIC_HINDSIGHT_FORGE==='1';
type Role='responder'|'reviewer';
type Tab='ticket'|'library'|'review'|'outcomes';
const names:Record<Tab,string>={ticket:'This ticket',library:'Playbooks',review:'Review',outcomes:'Outcomes'};
const labels:Record<string,string>={helped:'Helped mitigate','did-not-help':'Didn’t help','not-applicable':'Not applicable',practiced:'Practice finished'};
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
 ['signals','Matching words or phrases (two or more, comma-separated)','export, stuck',3,150,false],
 ['body','First safe step','Check whether jobs are being picked up…',8,540,true],
];
const correction:Field[]=[
 ['question','What should we check first?','Is the worker picking up jobs?',5,185,false],
 ['keepLabel','Keep the existing step when','No jobs are being picked up',1,68,false],
 ['altLabel','Try something else when','Jobs are being picked up',1,68,false],
 ['body','Alternative guidance','Inspect job errors before restarting…',8,540,true],
 ['reason','What did this ticket tell you?','The restart did not help because…',8,340,true],
];
function ProposalForm({run,onSave,onCancel,busy}:{run?:Run;onSave:(c:Command)=>void;onCancel:()=>void;busy:boolean}){
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const values=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,String(v)]));
  onSave(run?{...values,type:'propose',cardId:run.cardId,runId:run.id}:{...values,type:'newCard'});
 }
 return <form className="proposal" onSubmit={submit}>
  <h3>{run?'Propose a safer branch':'Propose a playbook'}</h3>
  <p className="muted">Write guidance that can be shared with this project. Don’t paste customer details, credentials, or restricted ticket content.</p>
  {(run?correction:first).map(([key,name,placeholder,minLength,maxLength,long])=><label key={key}>{name}
   {long?<textarea name={key} placeholder={placeholder} minLength={minLength} maxLength={maxLength} rows={3} required/>:<input name={key} placeholder={placeholder} minLength={minLength} maxLength={maxLength} required/>}
  </label>)}
  <div className="actions"><button className="primary" type="submit" disabled={busy}>Send for review</button><button type="button" className="plain" onClick={onCancel}>Cancel</button></div>
 </form>;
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
  if(found){setActive(found.id);return;}
  void perform({type:'start',cardId:c.id,mode},mode==='live'?'Live guidance started.':'Practice started. Nothing runs on your systems.',
   m=>setActive(m.runs.findLast(r=>r.cardId===c.id&&r.mode===mode)?.id));
 }
 function renderCard(c:Card,match?:string[]){
  const v=newest(c);
  return <article className="guide" key={c.id}>
   <header className="row"><h3>{c.title}</h3><span className="badge">{old(c)?'Review overdue':'Version '+v.number}</span></header>
   <p className="caption">{match?'Matched: ':'Signals: '}{(match??c.signals).join(' · ')}</p>
   <p className="lead">{v.nodes[v.root].text}</p>
   <div className="actions"><button className="primary" onClick={()=>open(c)}>{match?'Open guidance':'Open playbook'}</button></div>
  </article>;
 }
 function runView(c:Card,r:Run){
  const v=c.versions.find(v=>v.number===r.version)!;const step=v.nodes[r.node],practice=r.mode==='practice';
  const cmd=(type:string,more:Record<string,string|number>={})=>({type,cardId:c.id,runId:r.id,...more});
  const outcome=(x:string)=>perform(cmd('finish',{outcome:x}),'Outcome recorded.');
  const pending=model?.proposals.some(p=>p.runId===r.id&&p.status==='pending');
  return <article className="run-block">
   <p className="caption">{practice?'Practice':'Live guidance'} / v{v.number}</p>
   {r.path.length>0&&<ol className="path" aria-label="Checks completed">{r.path.map((x,i)=><li key={i}>{x.label}</li>)}</ol>}
   {r.final?<><h3>{labels[r.final]}</h3><p className="muted">{practice?'Practice is counted separately from live outcomes.':'Saved against this playbook version.'}</p>
   {r.final==='did-not-help'&&v.number===newest(c).number&&(
    pending?<p className="quiet">{model?.demoMode&&model.canReview?'Correction waiting for review. Demo mode is on, so you can approve it yourself in Review.':'Correction waiting for a second person to review.'}</p>:
    draft?<ProposalForm run={r} onSave={x=>void perform(x,'Sent for review; published guidance is unchanged.',()=>setDraft(false))} onCancel={()=>setDraft(false)} busy={busy}/>:
    <div><button className="primary" onClick={()=>setDraft(true)}>Propose a correction</button></div>)}</>:
   <><h3>{step.text}</h3>
   {step.kind==='check'?<>
    {practice&&<p className="muted">The simulated observation is “{step.choices?.at(-1)?.label}”. Which finding is supported?</p>}
    <div className="actions">{step.choices?.map((choice,index)=><button key={choice.next} disabled={busy} className="secondary" onClick={()=>{
     if(practice&&index!==step.choices!.length-1){setCoach('That finding isn’t supported by the observation. Try again.');return}
     setCoach('');void perform(cmd('choose',{index}),'Finding recorded.');
    }}>{choice.label}</button>)}</div>
    {coach&&<p role="status" className="quiet">{coach}</p>}
    {!practice&&<div><button className="plain" disabled={busy} onClick={()=>void outcome('not-applicable')}>Not applicable</button></div>}
   </>:practice?<div><button className="primary" disabled={busy} onClick={()=>void perform(cmd('finish'),'Practice finished.')}>Finish practice</button></div>:
   <><p className="muted">Record what happened after you checked. Hindsight doesn’t execute this guidance.</p>
    <div className="actions">{['helped','did-not-help','not-applicable'].map(x=><button key={x} disabled={busy} className={x==='helped'?'primary':'secondary'} onClick={()=>void outcome(x)}>{labels[x]}</button>)}</div></>}
   </>}
  </article>;
 }
 function details(c:Card){
  if(run)return runView(c,run);
  const v=newest(c);
  return <article className="guide">
   <header className="row"><h3>{c.title}</h3><span className="badge">Version {v.number}</span></header>
   <p className="lead">{v.nodes[v.root].text}</p>
   {v.source&&<p className="caption">Source: {v.source}</p>}
   {v.note&&<p className="quiet">Latest approved change: {v.note}</p>}
   {old(c)?<p className="quiet">Review overdue. This guidance will not appear on new tickets.</p>:
    <div className="actions">
     {model?.matches.some(m=>m.id===c.id)&&<button disabled={busy} className="primary" onClick={()=>start(c,'live')}>Start live guidance</button>}
     <button disabled={busy} className="secondary" onClick={()=>start(c,'practice')}>Practise this playbook</button>
    </div>}
  </article>;
 }
 return <>
  <Head><title>Hindsight</title><meta name="description" content="Review, practise, and improve Jira incident guidance."/></Head>
  <main id="app">
   <header className="brand"><span className="mark" aria-hidden="true">H</span><h1>Hindsight</h1><span className="badge">{forge?'Jira project':'Fictional demo'}</span></header>
   {model?.demo&&<aside className="demo-bar" aria-label="Demo controls">
    <label>Ticket<select aria-label="Demo ticket" value={issue} disabled={busy} onChange={e=>{setIssue(e.target.value);navigate('ticket')}}>{model.demoIssues?.map(i=><option key={i.id} value={i.id}>{i.key} · {i.summary}</option>)}</select></label>
    <label>Role<select aria-label="Demo role" value={role} disabled={busy} onChange={e=>{setRole(e.target.value as Role);setActive(undefined);setDraft(false)}}><option value="responder">Responder</option><option value="reviewer">Reviewer</option></select></label>
    <button className="plain" disabled={busy} onClick={()=>void perform({type:'reset'},'Demo reset.',()=>navigate('ticket'))}>Reset demo</button>
   </aside>}
   {model&&<nav aria-label="Hindsight views">{(Object.keys(names) as Tab[]).map(k=><button key={k} disabled={busy} aria-current={k===tab?'page':undefined} onClick={()=>navigate(k)}>{names[k]}</button>)}</nav>}
   <div className="announcements" aria-live="polite">{notice&&<p className="notice">{notice}</p>}{error&&<p role="alert" className="error">{error} <button className="plain" onClick={()=>void request(issue,role).then(m=>{setModel(m);setError('')}).catch(()=>{})}>Refresh</button></p>}</div>
   {!model&&!error&&<p role="status">Loading playbooks…</p>}
   {model&&tab==='ticket'&&<section className="section"><p className="issue-key">{model.issue.key}</p><h2>{model.issue.summary}</h2>
    {selected?<><button className="plain back" onClick={clear}>Back to suggestions</button>{details(selected)}</>:<>
     <p className="muted">Matches use the ticket’s summary and labels. Verify the finding before acting.</p>
     {model.matches.length?model.matches.map(m=>{const c=model.cards.find(x=>x.id===m.id);return c?renderCard(c,m.hits):null}):<div className="empty"><h3>No approved match</h3><p>Check the actual evidence, or draft guidance once the incident is understood.</p></div>}
     <button className="plain" onClick={()=>setDraft(!draft)}>Propose guidance from this ticket</button>
     {draft&&<ProposalForm busy={busy} onCancel={()=>setDraft(false)} onSave={x=>void perform(x,'Sent for review.',()=>setDraft(false))}/>}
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
     <header className="row"><h3>{q.title??model.cards.find(c=>c.id===q.cardId)?.title??'Correction'}</h3><span className="badge">{q.selfApproved?'approved · demo self-review':q.status}</span></header>
     {q.source&&<p className="caption">Source: {q.source}</p>}
     {q.kind==='branch'?<><p className="lead">{q.question}</p><dl><dt>{q.keepLabel}</dt><dd>Keep the current guidance.</dd><dt>{q.altLabel}</dt><dd>{q.body}</dd></dl><p className="quiet">Evidence: {q.reason}</p></>:<p>{q.body}</p>}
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
