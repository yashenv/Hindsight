use serde_json::{json, Value as V};
use std::{collections::BTreeSet, mem, ptr, slice};
type Result<T> = std::result::Result<T, String>;
const AGE: i64 = 90 * 86_400_000;
const VERSION: &str = "versions";
fn t<'a>(v: &'a V,k:&str)-> &'a str {v[k].as_str().unwrap_or("")}
fn n(v:&V,k:&str)->i64{v[k].as_i64().unwrap_or_default()}
fn a<'a>(v:&'a V,k:&str)-> &'a [V]{v[k].as_array().map(Vec::as_slice).unwrap_or(&[])}
fn am<'a>(v:&'a mut V,k:&str)-> &'a mut Vec<V>{v[k].as_array_mut().expect("internal state array")}
fn require(ok:bool,msg:&str)->Result<()> { if ok {Ok(())} else {Err(msg.into())} }
fn trim<'a>(cmd:&'a V,k:&str,min:usize,max:usize)->Result<&'a str>{
 let v=t(cmd,k).trim();let l=v.chars().count();require(l>=min&&l<=max,&format!("{k} must be {min}–{max} characters."))?;Ok(v)
}
fn phrase(s:&str)->String {s.to_lowercase().split(|c:char|!c.is_alphanumeric()).filter(|s|!s.is_empty()).collect::<Vec<_>>().join(" ")}
pub fn empty()->V{json!({"cards":[],"proposals":[],"runs":[]})}
pub fn demo_issues()->V{json!([
 {"id":"demo-31","key":"OPS-31","summary":"Photo export jobs stuck at 0%","labels":["export","photo-jobs"]},
 {"id":"demo-32","key":"OPS-32","summary":"Photo export jobs stuck at 0% after a deploy","labels":["export","photo-jobs"]},
 {"id":"demo-33","key":"OPS-33","summary":"Invoice preview text is clipped","labels":["billing"]}
])}
fn tip(id:&str,text:&str)->V{json!({"id":id,"kind":"action","text":text})}
pub fn seed(now:i64)->V{
 let ago=now-8*86_400_000;
 json!({"cards":[
 {"id":"export-worker","title":"Exports stuck at 0%","signals":["export","stuck"],"lastReviewed":ago,"versions":[
  {"number":1,"at":ago,"source":"Demo fixture","root":"restart","nodes":{"restart":tip("restart","Verify there is no active job, then check the approved worker restart procedure. Confirm whether the queue drains.")}}]},
 {"id":"storage","title":"Exports fail with a disk warning","signals":["export","disk"],"lastReviewed":ago,"versions":[
  {"number":1,"at":ago,"source":"Demo fixture","root":"disk","nodes":{"disk":{"id":"disk","kind":"check","text":"Does the dashboard report a full export volume?","choices":[{"label":"Yes, full","next":"release"},{"label":"No or unknown","next":"escalate"}]},
    "release":tip("release","Ask the storage owner to inspect the export volume. Confirm free space before retrying."),
    "escalate":tip("escalate","Check the latest export error with the service owner.")}}]}
 ],"proposals":[],"runs":[],"demoMode":true})
}
fn version(c:&V,number:i64)->&V {
 let versions=a(c,VERSION);
 if number==0{versions.last().unwrap_or(&V::Null)}else{versions.iter().find(|v|n(v,"number")==number).unwrap_or(&V::Null)}
}
fn hits(c:&V,issue:&V,now:i64)->Option<Vec<String>>{
 if now-n(c,"lastReviewed")>AGE{return None}
 let labels=a(issue,"labels").iter().filter_map(V::as_str).collect::<Vec<_>>().join(" ");
 let hay=format!(" {} ",phrase(&format!("{} {}",t(issue,"summary"),labels)));
 let keys=a(c,"signals");let hits=keys.iter().filter_map(V::as_str).filter(|s|hay.contains(&format!(" {} ",phrase(s)))).map(str::to_owned).collect::<Vec<_>>();
 // Any one matching word suggests the playbook; present() ranks by how many matched.
 (!hits.is_empty()).then_some(hits)
}
pub fn stats(state:&V)->V{
 let mut rows=vec![];
 for c in a(state,"cards"){
  for v in a(c,VERSION){
   let runs=a(state,"runs").iter().filter(|r|r["cardId"]==c["id"]&&r["version"]==v["number"]);
   let live=runs.clone().filter(|r|t(r,"mode")=="live").collect::<Vec<_>>();
   let practice=runs.filter(|r|t(r,"mode")=="practice").collect::<Vec<_>>();
   let reported=live.iter().filter(|r|!t(r,"final").is_empty()).count();
   let na=live.iter().filter(|r|t(r,"final")=="not-applicable").count();
   let mut times=live.iter().filter(|r|t(r,"final")=="helped").map(|r|(n(r,"finishedAt")-n(r,"startedAt")).max(0)).collect::<Vec<_>>();
   times.sort_unstable();
   let median=(!times.is_empty()).then(||if times.len()%2==1 {times[times.len()/2] as f64} else {(times[times.len()/2]+times[times.len()/2-1]) as f64/2.0});
   rows.push(json!({"cardId":c["id"],"title":c["title"],"version":v["number"],"started":live.len(),"reported":reported,
    "applicable":reported-na,"helped":times.len(),"notApplicable":na,"medianMs":median,"practiceStarted":practice.len(),
    "practiceCompleted":practice.iter().filter(|r|t(r,"final")=="practiced").count()}));
  }
 }json!(rows)
}
pub fn present(s:&V, ctx:&V)->V{
 let admin=ctx["canReview"]==true;let issue=&ctx["issue"];let actor=t(ctx,"actor");
 let now=n(ctx,"now");let permitted=a(ctx,"readableSourceKeys");
 let mut cards=a(s,"cards").to_vec();
 for c in &mut cards {for v in am(c,VERSION){let source=t(v,"source");if source!="Demo fixture"&&!permitted.iter().any(|p|p.as_str()==Some(source)){v["source"]=V::Null;} }}
 let mut matches=cards.iter().filter_map(|c|hits(c,issue,now).map(|h|json!({"id":c["id"],"hits":h}))).collect::<Vec<_>>();
 matches.sort_by_key(|m|std::cmp::Reverse(a(m,"hits").len()));
 let proposals=a(s,"proposals").iter().filter(|p|admin||t(p,"author")==actor).map(|p| {
  let mut z=p.clone(); z["mine"]=json!(t(p,"author")==actor);z.as_object_mut().unwrap().remove("author");
  if !permitted.contains(&z["source"]){z["source"]=V::Null;} z
 }).collect::<Vec<_>>();
 let runs=a(s,"runs").iter().filter(|r|r["issueId"]==issue["id"]&&t(r,"actor")==actor).map(|r|{let mut r=r.clone();r.as_object_mut().unwrap().remove("actor");r}).collect::<Vec<_>>();
 json!({"issue":issue,"canReview":admin,"demo":ctx["demo"],"cards":cards,"matches":matches,"proposals":proposals,"runs":runs,"metrics":stats(s),"demoMode":s["demoMode"]==true})
}
pub fn apply(mut s:V,cmd:&V,ctx:&V)->Result<V>{
 let actor=t(ctx,"actor");let now=n(ctx,"now");let id=t(ctx,"id");let issue=&ctx["issue"];let source=t(issue,"key");let kind=t(cmd,"type");
 require(!actor.is_empty()&&!t(issue,"id").is_empty()&&!id.is_empty()&&now>0,"Open an issue before making changes.")?;
 if kind=="seed"{
  require(ctx["canReview"]==true&&a(&s,"cards").is_empty()&&a(&s,"proposals").is_empty(),"Only a reviewer can seed an empty workspace.")?;
  return Ok(seed(now));
 }
 // Demo data lets one person walk the whole loop; ending demo mode restores the
 // second-reviewer rule for real guidance.
 if kind=="endDemo"{
  require(ctx["canReview"]==true,"Only a project reviewer can end demo mode.")?;
  s["demoMode"]=json!(false);
  return Ok(s);
 }
 if kind=="newCard"{
  let title=trim(cmd,"title",4,110)?;
  let sig=trim(cmd,"signals",3,150)?.split(',').map(phrase).filter(|s|!s.is_empty()).collect::<BTreeSet<_>>();
  require((1..=5).contains(&sig.len()),"Provide one to five matching words.")?;
  let body=trim(cmd,"body",8,540)?;
  let mut proposal=json!({"id":id,"kind":"new","title":title,"signals":sig,"body":body,
    "author":actor,"source":source,"at":now,"status":"pending"});
  // Optional yes/no check: "No" keeps the first step, "Yes" leads to the second.
  if !t(cmd,"question").trim().is_empty()||!t(cmd,"altBody").trim().is_empty(){
   proposal["question"]=json!(trim(cmd,"question",5,185)?);
   proposal["altBody"]=json!(trim(cmd,"altBody",8,540)?);
  }
  am(&mut s,"proposals").push(proposal);
  return Ok(s);
 }
 if kind=="review"{
  require(ctx["canReview"]==true,"Only a project reviewer can publish or reject.")?;
  let pi=a(&s,"proposals").iter().position(|p|p["id"]==cmd["id"]&&t(p,"status")=="pending").ok_or("This proposal is no longer pending.")?;
  let p=s["proposals"][pi].clone();
  let self_review=t(&p,"author")==actor;
  require(!self_review||s["demoMode"]==true,"A different reviewer must review this proposal.")?;
  let decision=t(cmd,"decision");
  require(matches!(decision,"approve"|"reject"),"Choose approve or reject.")?;
  if decision=="approve"{
   if t(&p,"kind")=="new"{
    require(!a(&s,"cards").iter().any(|c|t(c,"title").eq_ignore_ascii_case(t(&p,"title"))),"That playbook title already exists.")?;
    let mut nodes=json!({"start":tip("start",t(&p,"body"))});let mut root="start";
    if !t(&p,"question").is_empty(){
     nodes["alt"]=tip("alt",t(&p,"altBody"));
     nodes["check"]=json!({"id":"check","kind":"check","text":p["question"],"choices":[{"label":"No","next":"start"},{"label":"Yes","next":"alt"}]});
     root="check";
    }
    am(&mut s,"cards").push(json!({"id":p["id"],"title":p["title"],"signals":p["signals"],"lastReviewed":now,
     "versions":[{"number":1,"at":now,"source":p["source"],"root":root,"nodes":nodes}]}));
   }else{
    let card=am(&mut s,"cards").iter_mut().find(|c|c["id"]==p["cardId"]).ok_or("Playbook is unavailable.")?;
    let before=version(card,0);let number=n(before,"number");
    require(number==n(&p,"baseVersion"),"The playbook changed. Reject the old draft and make a new one.")?;
    let check=format!("check-{}",t(&p,"id"));let alt=format!("alt-{}",t(&p,"id"));let target=t(&p,"node");
    let root=if t(before,"root")==target{&check}else{t(before,"root")}.to_string();
    let mut nodes=before["nodes"].clone();
    for node in nodes.as_object_mut().unwrap().values_mut() {
     if t(node,"kind")=="check" {for choice in am(node,"choices"){if t(choice,"next")==target{choice["next"]=json!(check)}}}
    }
    nodes[&check]=json!({"id":check,"kind":"check","text":p["question"],"choices":[{"label":p["keepLabel"],"next":target},{"label":p["altLabel"],"next":alt}]});
    nodes[&alt]=tip(&alt,t(&p,"body"));
    am(card,VERSION).push(json!({"number":number+1,"at":now,"source":p["source"],"root":root,"nodes":nodes,"note":p["reason"]}));
    card["lastReviewed"]=json!(now);
   }
  }
  s["proposals"][pi]["status"]=json!(if decision=="approve"{"approved"}else{"rejected"});
  s["proposals"][pi]["reviewedAt"]=json!(now);
  if self_review&&decision=="approve"{s["proposals"][pi]["selfApproved"]=json!(true);}
  return Ok(s);
 }
 let card=a(&s,"cards").iter().find(|c|c["id"]==cmd["cardId"]).ok_or("Playbook is unavailable.")?;
 let current=version(card,0);let current_num=n(current,"number");
 if kind=="start"{
  let mode=t(cmd,"mode");
  require(matches!(mode,"live"|"practice"),"Choose live or practice.")?;
  require(now-n(card,"lastReviewed")<=AGE,"This playbook is due for review.")?;
  if mode=="live" {
   require(hits(card,issue,now).is_some(),"The current issue does not match this playbook.")?;
   require(!a(&s,"runs").iter().any(|r|t(r,"mode")=="live"&&r["issueId"]==issue["id"]&&r["cardId"]==cmd["cardId"]&&n(r,"version")==current_num),
    "A live run already exists for this issue and version.")?;
  }
  let root=current["root"].clone();
  am(&mut s,"runs").push(json!({"id":id,"actor":actor,"issueId":issue["id"],"cardId":cmd["cardId"],"version":current_num,"mode":mode,"node":root,"path":[],"startedAt":now}));
  return Ok(s);
 }
 let ri=a(&s,"runs").iter().position(|r|r["id"]==cmd["runId"]&&r["issueId"]==issue["id"]&&r["cardId"]==cmd["cardId"]).ok_or("Start the playbook on this issue first.")?;
 let run=&s["runs"][ri];require(t(run,"actor")==actor,"Only the original responder can update this run.")?;
 let v=version(card,n(run,"version"));let node=&v["nodes"][t(run,"node")];let mode=t(run,"mode");let is_check=t(node,"kind")=="check";
 if kind=="propose"{
  // A correction can follow a step that failed or one that worked but could be safer;
  // "not applicable" means the playbook did not fit, so there is nothing to correct.
  require(mode=="live"&&!t(run,"final").is_empty(),"Record how the playbook went on this ticket first.")?;
  require(t(run,"final")!="not-applicable","This playbook did not fit the ticket, so there is nothing to correct.")?;
  require(n(run,"version")==current_num,"This playbook has already changed.")?;
  require(!a(&s,"proposals").iter().any(|p|p["runId"]==cmd["runId"]&&t(p,"status")=="pending"),"A correction is already pending for this run.")?;
  let question=trim(cmd,"question",5,185)?;let keep=trim(cmd,"keepLabel",1,68)?;let alt=trim(cmd,"altLabel",1,68)?;
  require(phrase(keep)!=phrase(alt),"The two findings must differ.")?;
  let body=trim(cmd,"body",8,540)?;let reason=trim(cmd,"reason",8,340)?;
  let node_id=node["id"].clone();
  am(&mut s,"proposals").push(json!({"id":id,"kind":"branch","cardId":cmd["cardId"],"baseVersion":current_num,"node":node_id,"runId":cmd["runId"],
   "author":actor,"source":source,"at":now,"status":"pending","question":question,"keepLabel":keep,"altLabel":alt,"body":body,"reason":reason}));
  return Ok(s);
 }
 require(t(run,"final").is_empty(),"This outcome is already recorded.")?;
 match kind{
  "back"=>{
   let last=am(&mut s["runs"][ri],"path").pop().ok_or("You are already at the first question.")?;
   s["runs"][ri]["node"]=last["node"].clone();
  }
  "choose"=>{
   require(is_check,"This step has no choice.")?;
   let choices=a(node,"choices");let ix=cmd["index"].as_u64().and_then(|i|usize::try_from(i).ok()).filter(|i|*i<choices.len()).ok_or("Select a valid finding.")?;
   require(mode!="practice"||ix==choices.len()-1,"That finding is not supported by the practice prompt.")?;
   let to=choices[ix]["next"].clone();let log=json!({"node":node["id"],"label":choices[ix]["label"]});
   am(&mut s["runs"][ri],"path").push(log);s["runs"][ri]["node"]=to;
  }
  "finish"=>{
   let outcome=if mode=="practice" {require(!is_check,"Choose a finding first.")?;"practiced"}else{
    let x=t(cmd,"outcome");require(matches!(x,"helped"|"did-not-help"|"not-applicable"),"Choose an outcome.")?;
    require(!is_check||x=="not-applicable","Choose a finding first.")?;x};
   s["runs"][ri]["final"]=json!(outcome);s["runs"][ri]["finishedAt"]=json!(now);
  }
  _=>return Err("Unknown action.".into())
 }
 Ok(s)
}
pub fn call(v:&V)->Result<V> {Ok(match t(v,"op"){
 "empty"=>empty(),
 "seed"=>seed(n(v,"now")),
 "demoIssues"=>demo_issues(),
 "apply"=>apply(v["state"].clone(),&v["cmd"],&v["ctx"])?,
 "present"=>present(&v["state"],&v["ctx"]),
 _=>return Err("Unknown engine operation.".into())
})}
#[no_mangle] pub extern "C" fn reserve(size:u32)->*mut u8 {
 let mut b=vec![0;size as usize].into_boxed_slice();let p=b.as_mut_ptr();mem::forget(b);p
}
#[no_mangle] pub unsafe extern "C" fn release(p:*mut u8,size:u32) {if size!=0{drop(Box::from_raw(ptr::slice_from_raw_parts_mut(p,size as usize)))}}
#[no_mangle] pub unsafe extern "C" fn execute(p:*const u8,size:u32)->u64{
 let response=match serde_json::from_slice::<V>(slice::from_raw_parts(p,size as usize)){
  Ok(v)=>match call(&v){Ok(value)=>json!({"ok":true,"value":value}),Err(error)=>json!({"ok":false,"error":error})},
  Err(_)=>json!({"ok":false,"error":"Invalid input."})
 };
 let mut output=serde_json::to_vec(&response).unwrap().into_boxed_slice();
 let packed=((output.len() as u64)<<32)|(output.as_mut_ptr() as usize as u64&0xFFFF_FFFF);
 mem::forget(output);packed
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn unrelated_issue_does_not_match() {
  let now=2_000_000_000_000i64;
  let ctx=json!({"issue":demo_issues()[2],"actor":"responder","now":now});
  assert!(a(&present(&seed(now),&ctx),"matches").is_empty());
 }
 #[test]
 fn no_changes_without_a_verified_context() {
  assert!(apply(empty(),&json!({"type":"seed"}),&json!({"canReview":true})).is_err());
 }
}
