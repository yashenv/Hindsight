const test=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../src/engine.cjs');
const {safe,fail}=require('../src/respond.cjs');

const quiet={error(){}};

test('a successful handler returns its value unchanged',async()=>{
 assert.deepEqual(await safe(async()=>({ok:1}),quiet)({}),{ok:1});
});

test('an engine validation error reaches the panel as a readable message instead of a crash',async()=>{
 const s=engine({op:'seed',now:Date.now()});
 const handler=safe(async()=>engine({op:'apply',state:s,cmd:{type:'newCard',title:'xyz',signals:'export, stuck',body:'Check the queue first.'},
  ctx:{now:Date.now(),actor:'dev',canReview:true,issue:{id:'1',key:'MOBL-1',summary:'x',labels:[]},id:'1'}}),quiet);
 assert.deepEqual(await handler({}),{error:'title must be 4–110 characters.'});
});

test('messages written for users pass through',async()=>{
 assert.deepEqual(await safe(async()=>{throw fail('Open Hindsight from a Jira issue.')},quiet)({}),{error:'Open Hindsight from a Jira issue.'});
});

test('unexpected internal errors are logged but not shown to users',async()=>{
 const logged=[];
 const result=await safe(async()=>{throw new Error('kvs socket reset at 10.0.0.1')},{error:(...x)=>logged.push(x)})({});
 assert.deepEqual(result,{error:'Hindsight could not save that. Try again.'});
 assert.equal(logged.length,1);
});
