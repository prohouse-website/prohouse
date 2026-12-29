import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, createHash } from 'node:crypto';
import { invoiceWebhook } from '../src/invoice-hostex.js';
if (!globalThis.crypto) globalThis.crypto=webcrypto;
import { shouldWakeYield, sendYieldWakeup } from '../src/yield-wakeup.js';

const now=Date.parse('2027-01-05T00:00:00Z');
const env={YIELD_WAKEUP_EMAIL:'owner@example.test',RESEND_API_KEY:'fake'};
const event={event:'reservation_created',event_id:'01ARZ3NDEKTSV4RRFFQ69G5FAV', guest_name:'SECRET_NAME', guest_email:'secret@example.test'};
test('only valid booking created or explicit pending-to-confirmed events, with enabled destination and window',()=>{
 assert.equal(shouldWakeYield(event,env,now),true);
 assert.equal(shouldWakeYield(event,{},now),false);
 assert.equal(shouldWakeYield({...event,data:{property_id:999}},env,now),false);
 assert.equal(shouldWakeYield({...event,data:{property_id:12493596,check_in_date:'2027-02-01'}},env,now),false);
 assert.equal(shouldWakeYield({...event,data:{property_id:12493596,check_out_date:'2027-01-02'}},env,now),false);
 assert.equal(shouldWakeYield({...event,data:{property_id:12583435,check_in_date:'2027-01-30',check_out_date:'2027-02-02'}},env,now),true);
 assert.equal(shouldWakeYield({...event,event:'reservation_cancelled'},env,now),false);
 assert.equal(shouldWakeYield({...event,event:'listing_calendar_updated'},env,now),false);
 assert.equal(shouldWakeYield({...event,event_id:'bad'},env,now),false);
 assert.equal(shouldWakeYield(event,env,Date.parse('2027-01-31T13:00:00Z')),false);
 assert.equal(shouldWakeYield({...event,event:'reservation_updated',data:{previous_status:'wait_pay',status:'accepted'}},env,now),true);
 assert.equal(shouldWakeYield({...event,event:'reservation_updated',data:{previous_status:'accepted',status:'accepted'}},env,now),false);
});
test('send one minimal, idempotent signal, excluding all guest details',async()=>{
 let sent;
 assert.equal(await sendYieldWakeup(event,env,{now,sendFetch:async (url,options)=>{sent={url,options};return new Response('{}',{status:200})}}),true);
 const body=JSON.parse(sent.options.body);
 assert.deepEqual(body.to,['owner@example.test']);assert.equal(body.from,'ProHouse Yield <no-reply@prohouse.com.au>');
 assert.equal(body.subject,'ProHouse Auto Yield: Hostex reservation '+event.event_id);
 assert.equal(sent.options.headers['Idempotency-Key'],'hostex-yield/'+event.event_id);
 assert.doesNotMatch(sent.options.body,/SECRET_NAME|secret@example.test|guest_name|guest_email/);
});
test('transient errors retry with same idempotency key; permanent failure stops',async()=>{
 let attempts=[];
 assert.equal(await sendYieldWakeup(event,env,{now,sleep:async()=>{},sendFetch:async (_,o)=>{attempts.push(o.headers['Idempotency-Key']);return new Response('{}',{status:attempts.length<3?503:200})}}),true);
 assert.equal(attempts.length,3);assert.equal(new Set(attempts).size,1);
 let count=0;
 await assert.rejects(sendYieldWakeup(event,env,{now,sleep:async()=>{},sendFetch:async()=>{count++;return new Response('{}',{status:401})}}),/delivery failed/);
 assert.equal(count,1);
});
test('scope and event filtering make no requests when inactive',async()=>{
 let count=0;const sendFetch=async()=>{count++;throw Error('unexpected')};
 await sendYieldWakeup({...event,event:'transaction_created'},env,{now,sendFetch}); 
 await sendYieldWakeup(event,{}, {now,sendFetch});
 assert.equal(count,0);
});

test('invoice callback sends only after secret authentication; HTTP acknowledgement uses waitUntil',async t=>{
 const secret='test-auth-secret';const row={secret_hash:createHash('sha256').update(secret).digest('hex'),last_event_id:null};
 const db={prepare(sql){return {bind(...args){this.args=args;return this},first:async()=>row,async run(){if(sql.startsWith('UPDATE'))row.last_event_id=this.args[0];return {meta:{changes:1}}}}}};
 const webhookEnv={...env,INVOICE_HOSTEX_WEBHOOK_ENABLED:'true',LONGSTAY_DB:db};
 const request=token=>new Request('https://www.prohouse.com.au/operations/invoice/hostex/webhook',{method:'POST',headers:{'Hostex-Webhook-Secret-Token':token},body:JSON.stringify(event)});
 t.mock.method(Date,'now',()=>now);let sends=0;let jobs=[];
 t.mock.method(globalThis,'fetch',async (_,opts)=>{sends++;assert.doesNotMatch(opts.body,/SECRET_NAME|secret@example.test/);return new Response('{}',{status:200})});
 const ctx={waitUntil(job){jobs.push(job)}};
 assert.equal((await invoiceWebhook(request('wrong'),webhookEnv,ctx)).status,403);
 assert.equal(jobs.length,0);assert.equal(sends,0);
 assert.equal((await invoiceWebhook(request(secret),webhookEnv,ctx)).status,200);
 assert.equal(jobs.length,1);await Promise.all(jobs);assert.equal(sends,1);assert.equal(row.last_event_id,event.event_id);
});
