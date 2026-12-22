import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash,createHmac,randomBytes} from 'node:crypto';
import {invoiceHostex,normaliseBooking,invoiceWebhook,ensureInvoiceWebhook} from '../src/invoice-hostex.js';
import {invoicePortal} from '../src/invoice-portal.js';
import {calculateAmounts} from '../src/invoice-calculations.js';
import {validateInvoice} from '../src/invoice-email.js';
globalThis.crypto??=webcrypto;
const root='https://www.prohouse.com.au/operations/invoice/';
const r={reservation_code:'0-123-abc',stay_code:'0-123-abc',channel_id:'AG123',channel_type:'agoda',guest_name:'Test Guest',guest_email:'guest@example.com',check_in_date:'2026-12-22',check_out_date:'2026-12-24',booked_at:'2026-12-20T00:00:00Z',status:'accepted',property_id:1,guests:[{id_number:'never-output',id_images:['never-output']}],rates:{rate:{currency:'AUD',amount:300},commission:{currency:'AUD',amount:46.5},details:[{type:'ACCOMMODATION',currency:'AUD',amount:300},{type:'HOST_SERVICE_FEE',currency:'AUD',amount:-46.5}]},payment:{currency:'AUD',received_amount:253.5}};
const tx=[{id:1,reservation_code:r.reservation_code,currency:'AUD',status:'paid',direction:'expense',amount:5,item_name:'Stripe fee'},{id:2,reservation_code:r.reservation_code,currency:'AUD',status:'paid',direction:'income',amount:300,item_id:22,payment_method_name:'Credit card'},{id:3,reservation_code:r.reservation_code,currency:'AUD',status:'outstanding',direction:'expense',amount:99,item_name:'Stripe fee'},{id:4,reservation_code:r.reservation_code,currency:'AUD',status:'paid',direction:'income',amount:500,item_id:33,payment_method_name:'Credit card'}];
test('documented reservation detail and exact paid card fees map without exposing sensitive guest records',()=>{
 const b=normaliseBooking([r],tx);
 assert.equal(b.guest,'Test Guest');assert.equal(b.email,'guest@example.com');assert.equal(b.amount,300);assert.equal(b.commissionAmount,46.5);assert.equal(b.cardFee,5);assert.equal(b.cardPaid,300);assert.equal(b.receivedAmount,253.5);
 assert.doesNotMatch(JSON.stringify(b),/never-output/);assert.equal(b.channel,'Agoda');
 const missing=normaliseBooking([{...r,rates:{rate:{currency:'AUD',amount:null}}}],[]);
 assert.equal(missing.amount,null);assert.equal(missing.commissionAmount,null);assert.equal(missing.cardFee,null);
 assert.throws(()=>normaliseBooking([{...r,rates:{rate:{currency:'USD',amount:300}}}]),/AUD/);
 assert.throws(()=>normaliseBooking([{...r,status:'cancelled'}]),/not confirmed/);
});
test('multi-stay sums room and platform fees once; never duplicate payment or card transactions',()=>{
 const b=normaliseBooking([r,{...r,stay_code:'0-123_1-abc'}],tx);
 assert.equal(b.amount,600);assert.equal(b.commissionAmount,93);assert.equal(b.cardPaid,300);assert.equal(b.receivedAmount,253.5);
 assert.throws(()=>normaliseBooking([r,{...r,stay_code:'other',check_out_date:'2026-12-25'}]),/different stay dates/);
});
test('fixed fee overrides percentage; imported fees not double charged; manual additional charges still work',()=>{
 assert.deepEqual(calculateAmounts(300,15.5,10,'inclusive','deduct',46.5,5,'deduct'),{cents:30000,commission:4650,gst:2727,subtotal:27273,total:30000,net:24850,card:500});
 assert.equal(calculateAmounts(100,15.5,10,'exclusive','add',12.34,1.25,'add').total,12495);
 assert.throws(()=>calculateAmounts(100,15.5,10,'inclusive','deduct',-1,5,'deduct'));
});
test('only confirmed booking summaries exposed with live lookup, exact reference fallback and financial queries',async()=>{
 const calls=[];const api=async(env,path)=>{
  calls.push(path);
  if(path.startsWith('/transactions?'))return {transactions:tx};
  if(path.includes('reservation_code=AG123'))return {reservations:[]};
  return {reservations:[r,{...r,status:'cancelled',reservation_code:'cancelled'}]};
 };
 const env={HOSTEX_ACCESS_TOKEN:'fake'};
 const list=await invoiceHostex(new Request(root+'hostex/bookings?reference=AG123'),env,api);
 const body=await list.json();assert.equal(body.bookings.length,1);assert.equal(body.bookings[0].guest,'Test Guest');assert.equal(body.bookings[0].email,undefined);assert.match(calls[1],/channel_id=AG123/);
 const result=await invoiceHostex(new Request(root+'hostex/booking?code='+r.reservation_code),env,api);
 assert.equal((await result.json()).booking.cardFee,5);
 assert.equal(calls.filter(x=>x.startsWith('/transactions?')).length,1);
});
test('private Hostex endpoints require signed login; webhook requires its separate secret',async()=>{
 const key=randomBytes(32).toString('hex'),username='test@example.com',password='test-only';
 const verifier=createHmac('sha256',Buffer.from(key,'hex')).update('login:'+username+'\n'+password).digest('hex');
 const env={INVOICE_CONFIG:JSON.stringify({username,key,verifier,issuer:{name:'Test',abn:'00'}}),HOSTEX_ACCESS_TOKEN:'fake'};
 assert.equal((await invoicePortal(new Request(root+'hostex/bookings'),env)).status,401);
 assert.equal((await invoicePortal(new Request(root+'hostex/booking?code=0-123-abc'),env)).status,401);
 assert.equal((await invoicePortal(new Request(root+'hostex/status'),env)).status,401);
 const secret='test-only-webhook-secret',row={secret_hash:createHash('sha256').update(secret).digest('hex'),last_event_id:null};
 const db={prepare(sql){return {bind(...args){this.args=args;return this},first:async()=>row,async run(){if(sql.startsWith('UPDATE')){row.last_event_id=this.args[0];row.last_event_at=this.args[1]}return {meta:{changes:1}}}}}};
 const webhookEnv={INVOICE_HOSTEX_WEBHOOK_ENABLED:'true',LONGSTAY_DB:db};
 const payload=JSON.stringify({event:'reservation_created',event_id:'01ARZ3NDEKTSV4RRFFQ69G5FAV',guest:'never persist'});
 const request=token=>new Request(root+'hostex/webhook',{method:'POST',headers:{'Hostex-Webhook-Secret-Token':token},body:payload});
 assert.equal((await invoiceWebhook(request('bad'),webhookEnv)).status,403);assert.equal(row.last_event_id,null);
 assert.equal((await invoiceWebhook(request(secret),webhookEnv)).status,200);assert.equal(row.last_event_id,'01ARZ3NDEKTSV4RRFFQ69G5FAV');assert.doesNotMatch(JSON.stringify(row),/never persist/);
});
test('webhook provisioning creates only a separate invoice callback, stores hash not raw token',async()=>{
 const row={secret_hash:null,attempted_at:0},updates=[],calls=[];
 const db={prepare(sql){return {bind(...args){this.args=args;return this},first:async()=>row,async run(){if(sql.startsWith('UPDATE')){updates.push(this.args);if(sql.includes('attempted_at=?'))row.attempted_at=this.args[0];if(sql.includes('secret_hash=?'))row.secret_hash=this.args[1]}return {meta:{changes:1}}}}}};
 const secret='test-only-webhook-secret';
 const api=async(env,path,body)=>{calls.push([path,body]);if(path==='/webhooks')return body?{id:10,secret_token:secret}:{webhooks:[{id:3,url:'https://existing.example.com/webhook'}]};return {reservations:[r]}};
 const env={INVOICE_HOSTEX_WEBHOOK_ENABLED:'true',LONGSTAY_DB:db,HOSTEX_ACCESS_TOKEN:'fake'};
 await ensureInvoiceWebhook(env,api);assert.equal(calls.at(-1)[1].url,root+'hostex/webhook');assert.equal(calls.at(-1)[1].events.length,6);assert.equal(row.secret_hash,createHash('sha256').update(secret).digest('hex'));assert.doesNotMatch(JSON.stringify(updates),/test-only-webhook-secret|guest@example.com/);
 const length=calls.length;await ensureInvoiceWebhook(env,api);assert.equal(calls.length,length);
});
