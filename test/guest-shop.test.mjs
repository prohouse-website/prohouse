import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holidayName,nswPublicHolidays,requestDateError,sydneyToday} from '../public/assets/guest-shop-dates.js';
import {DatabaseSync} from 'node:sqlite';
import {guestShop,validateOrder,totalFor,verifyStripeSignature,retryShopMail} from '../src/guest-shop.js';
const origin='https://www.prohouse.com.au';
function d1(){
 const sqlite=new DatabaseSync(':memory:');
 const wrap=(sql,args=[])=>({bind:(...a)=>wrap(sql,a),run:async()=>({meta:{changes:sqlite.prepare(sql).run(...args).changes}}),first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)})});
 return {prepare:wrap,batch:async a=>Promise.all(a.map(x=>x.run()))};
}
function req(path,body,headers={}){return new Request(origin+'/api/shop/'+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined})}
const order={guest:'Test Guest',email:'guest@example.com',refundPolicyAccepted:'2026-12-27-v2',room:'2',date:'2099-02-15',method:'payid',items:[{id:'towel',qty:2}]};
test('PayID rounding, input validation and trusted catalogue pricing',()=>{
 assert.equal(totalFor(1999,'payid'),1799);assert.equal(totalFor(1999,'stripe'),1999);
 const catalogue=[{id:'towel',name:'Towel',cents:1000,active:1}];
 const x=validateOrder({...order,items:[{id:'towel',qty:2,cents:1}]},catalogue,'2026-01-01');assert.equal(x.total,1800);
 assert.equal(validateOrder({...order,email:'',booking:'ignored',notes:'ignored'},catalogue,'2026-01-01').email,'');
 assert.equal(validateOrder({...order,email:'bad address'},catalogue,'2026-01-01').email,'');
 for(const date of ['', '2025-12-31','2026-01-01'])assert.throws(()=>validateOrder({...order,date},catalogue,'2026-01-01'),/tomorrow/);
 assert.equal(validateOrder({...order,date:'2026-01-02'},catalogue,'2026-01-01').date,'2026-01-02');
 for(const method of ['payid','stripe'])for(const refundPolicyAccepted of [undefined,false,'old-version','2026-12-27-v1'])assert.throws(()=>validateOrder({...order,method,refundPolicyAccepted},catalogue,'2026-01-01'),/refund policy/);
 assert.throws(()=>validateOrder({...order,items:[{id:'towel',qty:0}]},catalogue,'2026-01-01'));
 assert.throws(()=>validateOrder({...order,items:[{id:'towel',qty:1},{id:'towel',qty:1}]},catalogue,'2026-01-01'));
 assert.throws(()=>validateOrder({...order,date:'2026-02-30'},catalogue,'2026-01-01'));
});
test('catalogue, admin access, PayID order, confirmation and repeat verification',async()=>{
 const env={LONGSTAY_DB:d1(),RESEND_API_KEY:'test'},jobs=[],calls=[];
 const ctx={waitUntil:p=>jobs.push(p)}, authorised=async()=>true;
 const old=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{calls.push(JSON.parse(opts.body));return Response.json({id:'mock'})};
 try{
 const call=async(path,body,auth=authorised)=>guestShop(req(path,body),env,ctx,auth);
 assert.equal((await call('admin/orders',null,async()=>false)).status,403);
 const c=await (await call('catalogue')).json();assert.equal(c.services.length,4);assert.equal(c.stripe,false);assert.equal(c.services.find(s=>s.id==='towel').description,'One fresh bath towel and one bath mat.');
 assert.equal((await call('checkout',{...order,refundPolicyAccepted:undefined})).status,400);
 const result=await (await call('checkout',order)).json();assert.equal(result.status,'awaiting_payment');assert.equal(result.total,1800);
 await Promise.all(jobs.splice(0));assert.equal(calls.length,1);
 const {orders}=await (await call('admin/orders')).json();assert.equal(orders[0].email,'');
 assert.equal((await env.LONGSTAY_DB.prepare('SELECT version FROM shop_order_policy WHERE order_id=?').bind(orders[0].id).first()).version,'2026-12-27-v2');
 await call('admin/verify',{id:orders[0].id});await Promise.all(jobs.splice(0));assert.equal(calls.length,2);
 await call('admin/verify',{id:orders[0].id});await Promise.all(jobs.splice(0));assert.equal(calls.length,2);
 assert.equal((await (await call('status?order='+orders[0].id)).json()).status,'paid');
 await call('admin/services',{id:'towel',name:'Fresh towel',description:'One towel',category:'Amenities',cents:1200,active:false});
 assert.equal((await (await call('catalogue')).json()).services.length,3);
 assert.equal((await call('checkout',order)).status,400);
 await call('admin/services',{name:'Ironing',description:'Iron one item',category:'Housekeeping',cents:800,active:true});
 assert.equal((await (await call('catalogue')).json()).services.length,4);
 await retryShopMail(env);assert.equal(calls.length,2);
 const anonymousEmail=await (await call('checkout',{...order,email:'',items:[{id:'amenities',qty:1}],booking:'ignore',notes:'ignore'})).json();
 assert.equal(anonymousEmail.total,450);
 await Promise.all(jobs.splice(0));assert.equal(calls.length,3);assert.deepEqual(calls.at(-1).to,['hi@prohouse.com.au']);
 const noEmail=(await (await call('admin/orders')).json()).orders.find(o=>o.ref===anonymousEmail.ref);
 assert.equal(noEmail.email,'');assert.equal(noEmail.booking,'');assert.equal(noEmail.notes,'');
 await call('admin/verify',{id:noEmail.id});await Promise.all(jobs.splice(0));assert.equal(calls.length,4);assert.deepEqual(calls.at(-1).to,['hi@prohouse.com.au']);
 }finally{globalThis.fetch=old}
});
async function sign(raw,secret,ts){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Buffer.from(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(ts+'.'+raw))).toString('hex');return 't='+ts+',v1='+sig}
test('Stripe checkout and signed payment confirmation',async()=>{
 const secret='whsec_mock',env={LONGSTAY_DB:d1(),RESEND_API_KEY:'test',STRIPE_SECRET_KEY:'sk_test_mock',SHOP_STRIPE_WEBHOOK_SECRET:secret},jobs=[],emails=[];
 const old=globalThis.fetch;let id;
 globalThis.fetch=async(url,opts)=>{if(url.includes('stripe.com')){const p=opts.body;id=p.get('client_reference_id');assert.equal(p.get('line_items[0][price_data][unit_amount]'),'1000');assert.equal(p.has('customer_email'),false);return Response.json({id:'cs_mock',url:'https://checkout.stripe.com/mock'})}emails.push(JSON.parse(opts.body));return Response.json({id:'mock'})};
 const auth=async()=>true,ctx={waitUntil:p=>jobs.push(p)};
 try{
 const checkout=await guestShop(req('checkout',{...order,method:'stripe'}),env,ctx,auth);assert.equal(checkout.status,200);assert.equal((await checkout.json()).url,'https://checkout.stripe.com/mock');assert.equal(emails.length,0);
 const event={type:'checkout.session.completed',data:{object:{id:'cs_mock',metadata:{shop_order_id:id},client_reference_id:id,payment_status:'paid',amount_total:2000,currency:'aud'}}};
 const raw=JSON.stringify(event),ts=Math.floor(Date.now()/1000),sig=await sign(raw,secret,ts);
 assert.equal(await verifyStripeSignature(raw,sig,secret),true);
 assert.equal(await verifyStripeSignature(raw+'x',sig,secret),false);
 assert.equal(await verifyStripeSignature(raw,sig,secret,Date.now()+360000),false);
 const webhook=()=>guestShop(req('stripe/webhook',event,{'Stripe-Signature':sig}),env,ctx,auth);
 assert.equal((await guestShop(req('stripe/webhook',event,{'Stripe-Signature':'invalid'}),env,ctx,auth)).status,400);
 assert.equal((await webhook()).status,200);await Promise.all(jobs.splice(0));assert.equal(emails.length,1);
 assert.equal((await webhook()).status,200);await Promise.all(jobs.splice(0));assert.equal(emails.length,1);
 }finally{globalThis.fetch=old}
});

test('NSW public holidays, observed holidays and Sydney date restrictions',()=>{
 const expected2026=['2026-01-01','2026-01-26','2026-04-03','2026-04-04','2026-04-05','2026-04-06','2026-04-25','2026-04-27','2026-06-08','2026-10-05','2026-12-25','2026-12-26','2026-12-28'];
 const expected2027=['2027-01-01','2027-01-26','2027-03-26','2027-03-27','2027-03-28','2027-03-29','2027-04-25','2027-04-26','2027-06-14','2027-10-04','2027-12-25','2027-12-26','2027-12-27','2027-12-28'];
 assert.deepEqual([...nswPublicHolidays(2026).keys()].sort(),expected2026);assert.deepEqual([...nswPublicHolidays(2027).keys()].sort(),expected2027);
 assert.equal(holidayName('2028-01-03'),"New Year's Day (observed)");assert.equal(holidayName('2027-08-02'),'');
 assert.equal(sydneyToday(new Date('2026-12-27T13:30:00Z')),'2026-12-28');
 const catalogue=[{id:'towel',name:'Towel',cents:1000,active:1}];for(const method of ['stripe','payid'])for(const date of expected2027)assert.throws(()=>validateOrder({...order,date,method},catalogue,'2026-12-27'),/public holidays/);
 assert.throws(()=>validateOrder({...order,date:'2026-12-28'},catalogue,'2026-12-27'),/public holidays/);assert.equal(validateOrder({...order,date:'2026-12-29'},catalogue,'2026-12-27').date,'2026-12-29');assert.ok(requestDateError('2026-12-27','2026-12-27'));
});

test('admin blackout ranges block new orders and can be reopened',async()=>{
 const env={LONGSTAY_DB:d1(),RESEND_API_KEY:'test'},jobs=[],old=globalThis.fetch;globalThis.fetch=async()=>Response.json({id:'mock'});const call=(path,body,auth=async()=>true)=>guestShop(req(path,body),env,{waitUntil:p=>jobs.push(p)},auth);
 try{assert.equal((await call('admin/blackouts',{action:'block',start:'2099-02-15',end:'2099-02-17'},async()=>false)).status,403);assert.equal((await call('admin/blackouts',{action:'block',start:'2099-02-15',end:'2099-02-17'})).status,200);
 assert.deepEqual((await (await call('catalogue')).json()).blockedDates,['2099-02-15','2099-02-16','2099-02-17']);assert.deepEqual((await (await call('admin/blackouts')).json()).blockedDates,['2099-02-15','2099-02-16','2099-02-17']);
 assert.equal((await call('checkout',order)).status,400);env.STRIPE_SECRET_KEY='sk_test_mock';env.SHOP_STRIPE_WEBHOOK_SECRET='whsec_mock';assert.equal((await call('checkout',{...order,method:'stripe'})).status,400);assert.equal((await (await call('admin/orders')).json()).orders.length,0);
 assert.equal((await call('admin/blackouts',{action:'unblock',date:'2099-02-15'})).status,200);assert.equal((await call('checkout',order)).status,200);await Promise.all(jobs);assert.equal((await (await call('admin/orders')).json()).orders.length,1);
 assert.equal((await call('admin/blackouts',{action:'block',start:'2099-02-15',end:'2099-02-15'})).status,200);assert.equal((await (await call('admin/orders')).json()).orders.length,1);
 }finally{globalThis.fetch=old}
});
