const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const {tmpdir}=require('node:os');
const {mkdtempSync,rmSync}=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'hindsight-e2e-'));
 const port=process.env.TEST_PORT||'3217',url='http://127.0.0.1:'+port;
 const host=spawn(process.execPath,['tools/serve.cjs'],{env:{...process.env,PORT:port,HINDSIGHT_DEMO_STATE:path.join(folder,'state.json')},stdio:['ignore','pipe','inherit']});
 let browser;
 try{
  await new Promise((resolve,reject)=>{host.stdout.once('data',resolve);host.once('error',reject);host.once('exit',c=>reject(Error('demo stopped '+c)))});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1150,height:810}});
  const faults=[];page.on('pageerror',e=>faults.push(e.message));page.setDefaultTimeout(6500);
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const text=x=>page.locator('.section,.announcements').getByText(x,{exact:false}).filter({visible:true}).first().waitFor();
  await page.goto(url);
  await text('Photo export jobs stuck at 0%');
  // One word for one thing: the interface says playbook, never guidance.
  assert.equal(/guidance/i.test(await page.locator('#app').innerText()),false);
  await button('Open playbook').first().click();await button('Start on this ticket').click();
  await button('Didn’t help').click();await button('Propose a correction').click();
  // The correction form asks three things; the yes/no answer labels have defaults.
  await text('Add a check before this step');
  // Placeholders are generic, not tied to the demo's export playbook.
  assert.equal(/worker|restart/i.test(await page.locator('form.proposal').evaluate(f=>[...f.querySelectorAll('[placeholder]')].map(x=>x.placeholder).join(' '))),false);
  const edit={question:'Is the worker picking up jobs?',keepLabel:'No',altLabel:'Yes',
   body:'Inspect individual job errors before restarting a healthy worker.',reason:'Restarting did not help with a healthy worker.'};
  assert.equal(await page.locator('form.proposal [name]:visible').count(),3);
  for(const [k,v] of Object.entries({question:'xyz',body:edit.body,reason:edit.reason}))await page.locator('[name="'+k+'"]').fill(v);
  // A too-short answer is stopped in the form, before it reaches the engine.
  if(await page.locator('[name="question"]').evaluate(el=>el.checkValidity()))throw new Error('A 3-character question was accepted by the form.');
  await page.locator('[name="question"]').fill(edit.question);
  await button('Send for review').click();await text('Waiting for a second person to review');
  await button('Review').click();
  assert.equal(await button('Approve and publish').count(),0);
  await page.getByLabel('Demo role').selectOption('reviewer');
  await text('Demo mode is on');
  await text('Placed at the start of the playbook');
  await button('Approve and publish').click();await text('Published a new version');
  await page.getByLabel('Demo role').selectOption('responder');
  await page.getByLabel('Demo ticket').selectOption('demo-32');
  await text('after a deploy');await button('Open playbook').first().click();await text(edit.question);
  await button('Start on this ticket').click();await button(edit.keepLabel).click();
  // A wrong answer can be taken back before an outcome is recorded.
  await button('Change answer').click();await text(edit.question);
  await button(edit.altLabel).click();await text(edit.body);
  // Outcome choices explain themselves.
  await text('Right kind of issue, but this step didn’t fix it');
  await button('Helped').click();await text('You recorded “Helped” for OPS-32 on version 2');
  assert.equal(await button('Suggest an improvement').count(),1);
  // Reopening the ticket says a result already exists instead of silently showing it.
  await button('Back to suggestions').click();await button('Open playbook').first().click();
  assert.equal(await button('View your result').count(),1);
  await button('Playbooks').click();await button('Open playbook').first().click();
  // The playbook shows its branches and its history.
  assert.equal(await page.locator('.flow .answer').count(),2);
  await text('Version history');await text('Added check: '+edit.question);
  await button('Practise this playbook').click();await button(edit.keepLabel).click();
  await text('Not quite');
  await button(edit.altLabel).click();await button('Finish practice').click();await text('Practice finished');
  await button('Outcomes').click();
  const v2=page.locator('.metric').filter({hasText:'Exports stuck at 0%'}).filter({hasText:'Version 2'});
  const vals=await v2.locator('dd').allTextContents();
  await v2.getByText('Helped 1 of 1').waitFor();
  // The other numbers wait behind More details.
  assert.equal(await v2.locator('dd:visible').count(),0);
  assert.deepEqual([vals[0],vals[3]],['1 of 1 runs','1 of 1 runs']);
  await page.screenshot({path:path.join(tmpdir(),'hindsight-desktop.png'),fullPage:true});
  await page.getByLabel('Demo ticket').selectOption('demo-33');await text('No playbook matches yet');
  // A new playbook keeps a light form; the yes/no check is optional and starts collapsed.
  await button('Propose a playbook from this ticket').click();
  assert.equal(await page.locator('form.proposal [name]:visible').count(),3);
  // Reusing another playbook's words warns before a near-duplicate is proposed.
  await page.locator('[name="signals"]').fill('export, clipped');
  await text('Similar playbooks already use these words');
  await text('Exports stuck at 0%');
    for(const [k,v] of Object.entries({title:'Invoice text clipped',signals:'invoice',body:'Check the PDF renderer page size.'}))await page.locator('[name="'+k+'"]').fill(v);
  assert.equal(await page.getByText('Similar playbooks already use these words').count(),0);
  await page.getByText('Add a yes/no check (optional)').click();
  await page.locator('[name="question"]').fill('Is the text clipped only on mobile?');
  await page.locator('[name="altBody"]').fill('Check the mobile CSS breakpoint.');
  await button('Send for review').click();await text('Sent for review');
  await page.getByLabel('Demo role').selectOption('reviewer');await button('Review').click();
  assert.equal(await page.locator('.guide').filter({hasText:'Invoice text clipped'}).locator('.answer').count(),2);
  await button('Approve and publish').click();await text('Published a new version');
  await page.getByLabel('Demo role').selectOption('responder');await button('This ticket').click();
  await button('Open playbook').first().click();
  assert.equal(await page.locator('.flow .answer').count(),2);
  // A later correction made inside a lane says where it goes in Review.
  await button('Start on this ticket').click();await button('Yes').click();
  await button('Didn’t help').click();await button('Propose a correction').click();
  for(const [k,v] of Object.entries({question:'Does it happen only in Safari?',body:'Check the line-clamp and overflow rules for Safari.',reason:'The breakpoint was fine; only Safari clipped the text.'}))await page.locator('[name="'+k+'"]').fill(v);
  await button('Send for review').click();await text('Sent for review');
  await page.getByLabel('Demo role').selectOption('reviewer');await button('Review').click();
  await text('Placed after “Is the text clipped only on mobile?” → Yes');
  await button('Reject').click();
  await page.getByLabel('Demo role').selectOption('responder');await button('This ticket').click();
  await page.setViewportSize({width:375,height:800});
  await page.screenshot({path:path.join(tmpdir(),'hindsight-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.reload();await button('Outcomes').click();await v2.waitFor();
  assert.deepEqual(faults,[]);
  console.log('Browser: failed branch → proposal → second reviewer → next ticket → metrics → practice → no-match → mobile → persistence passed.');
 }finally{await browser?.close();host.kill();rmSync(folder,{force:true,recursive:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
