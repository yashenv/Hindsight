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
  await button('Open guidance').click();await button('Start live guidance').click();
  await button('Didn’t help').click();await button('Propose a correction').click();
  const edit={question:'Is the worker picking up jobs?',keepLabel:'No jobs are being picked up',altLabel:'Jobs are being picked up',
   body:'Inspect individual job errors before restarting a healthy worker.',reason:'Restarting did not help with a healthy worker.'};
  for(const [k,v] of Object.entries({...edit,question:'xyz'}))await page.locator('[name="'+k+'"]').fill(v);
  // A too-short answer is stopped in the form, before it reaches the engine.
  if(await page.locator('[name="question"]').evaluate(el=>el.checkValidity()))throw new Error('A 3-character question was accepted by the form.');
  await page.locator('[name="question"]').fill(edit.question);
  await button('Send for review').click();await text('Correction waiting');
  await button('Review').click();
  assert.equal(await button('Approve and publish').count(),0);
  await page.getByLabel('Demo role').selectOption('reviewer');
  await text('Demo mode is on');
  await button('Approve and publish').click();await text('Published a new version');
  await page.getByLabel('Demo role').selectOption('responder');
  await page.getByLabel('Demo ticket').selectOption('demo-32');
  await text('after a deploy');await button('Open guidance').click();await text(edit.question);
  await button('Start live guidance').click();await button(edit.altLabel).click();await text(edit.body);
  await button('Helped mitigate').click();await text('Saved against this playbook version.');
  await button('Playbooks').click();await button('Open playbook').first().click();
  await button('Practise this playbook').click();await button(edit.keepLabel).click();
  await text('That finding isn’t supported');
  await button(edit.altLabel).click();await button('Finish practice').click();await text('Practice is counted separately');
  await button('Outcomes').click();
  const v2=page.locator('.metric').filter({hasText:'Exports stuck at 0%'}).filter({hasText:'Version 2'});
  const vals=await v2.locator('dd').allTextContents();
  assert.deepEqual([vals[0],vals[1],vals[4]],['1 / 1','1 / 1 live runs','1 / 1 runs']);
  await page.screenshot({path:path.join(tmpdir(),'hindsight-desktop.png'),fullPage:true});
  await page.getByLabel('Demo ticket').selectOption('demo-33');await text('No approved match');
  await page.setViewportSize({width:375,height:800});
  await page.screenshot({path:path.join(tmpdir(),'hindsight-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.reload();await button('Outcomes').click();await v2.waitFor();
  assert.deepEqual(faults,[]);
  console.log('Browser: failed branch → proposal → second reviewer → next ticket → metrics → practice → no-match → mobile → persistence passed.');
 }finally{await browser?.close();host.kill();rmSync(folder,{force:true,recursive:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
