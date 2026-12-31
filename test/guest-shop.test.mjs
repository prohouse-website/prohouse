import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {receiptPdf,receiptText,REFUND_POLICY_VERSION} from '../src/guest-shop-receipt.js';
import {DatabaseSync} from 'node:sqlite';
import {guestShop,validateOrder,totalFor,verifyStripeSignature,retryShopMail,orderReference} from '../src/guest-shop.js';
const origin='https://www.prohouse.com.au';
function d1(){
 const sqlite=new DatabaseSync(':memory:');
 const wrap=(sql,args=[])=>({bind:(...a)=>wrap(sql,a),run:async()=>({meta:{changes:sqlite.prepare(sql).run(...args).changes}}),first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)})});
 return {prepare:wrap,batch:async a=>Promise.all(a.map(x=>x.run()))};
}
function req(path,body,headers={}){return new Request(origin+'/api/shop/'+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined})}
const order={guest:'Test Guest',email:'guest@example.com',refundPolicyAccepted:'2026-12-31-v4',room:'2',method:'payid',items:[{id:'towel',qty:2}]};
test('PayID rounding, input validation and trusted catalogue pricing',()=>{
 assert.equal(totalFor([{cents:1999,qty:1}],'payid'),1699);assert.equal(totalFor([{cents:1999,qty:1}],'stripe'),1999);
 assert.equal(totalFor([{cents:500,qty:2},{cents:1000,qty:1}],'payid'),1100);
 assert.equal(totalFor([{cents:100,qty:1},{cents:300,qty:1}],'payid'),2);
 const catalogue=[{id:'towel',name:'Towel',cents:1000,active:1}];
 const x=validateOrder({...order,items:[{id:'towel',qty:2,cents:1}]},catalogue,'2026-01-01');assert.equal(x.total,1400);
 assert.equal(validateOrder({...order,email:'',booking:'ignored',notes:'ignored'},catalogue,'2026-01-01').email,'');
 assert.equal(validateOrder({...order,email:'bad address'},catalogue,'2026-01-01').email,'');
 assert.equal(validateOrder(order,catalogue).date,'');
 for(const method of ['payid','stripe'])for(const refundPolicyAccepted of [undefined,false,'old-version','2026-12-27-v1','2026-12-27-v2','2026-12-31-v3'])assert.throws(()=>validateOrder({...order,method,refundPolicyAccepted},catalogue,'2026-01-01'),/refund policy/);
 assert.throws(()=>validateOrder({...order,items:[{id:'towel',qty:0}]},catalogue,'2026-01-01'));
 assert.throws(()=>validateOrder({...order,items:[{id:'towel',qty:1},{id:'towel',qty:1}]},catalogue,'2026-01-01'));
 assert.equal(validateOrder({...order,date:'2026-02-30'},catalogue).date,'');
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
 const result=await (await call('checkout',order)).json();assert.equal(result.status,'awaiting_payment');assert.equal(result.total,1400);assert.match(result.ref,/^TEST[A-HJ-NP-Z2-9]{4}$/);
 await Promise.all(jobs.splice(0));assert.equal(calls.length,1);
 const {orders}=await (await call('admin/orders')).json();assert.equal(orders[0].email,'');
 assert.equal((await env.LONGSTAY_DB.prepare('SELECT version FROM shop_order_policy WHERE order_id=?').bind(orders[0].id).first()).version,'2026-12-31-v4');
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
 assert.equal(anonymousEmail.total,200);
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

test('date-free checkout ignores legacy dates and leaves historical dates intact',async()=>{
 const env={LONGSTAY_DB:d1(),RESEND_API_KEY:'test'},jobs=[],old=globalThis.fetch;globalThis.fetch=async()=>Response.json({id:'mock'});const call=(path,body)=>guestShop(req(path,body),env,{waitUntil:p=>jobs.push(p)},async()=>true);
 try{await call('catalogue');await env.LONGSTAY_DB.prepare('INSERT INTO shop_blackouts (day,created) VALUES (?,?)').bind('2099-02-15','old').run();
 const result=await call('checkout',{...order,date:'2099-02-15'});assert.equal(result.status,200);await Promise.all(jobs);const {orders}=await (await call('admin/orders')).json();assert.equal(orders[0].requested_date,'');
 assert.equal((await env.LONGSTAY_DB.prepare('SELECT day FROM shop_blackouts').first()).day,'2099-02-15');
 await env.LONGSTAY_DB.prepare('UPDATE shop_orders SET requested_date=? WHERE id=?').bind('2099-02-15',orders[0].id).run();assert.equal((await (await call('admin/orders')).json()).orders[0].requested_date,'2099-02-15');
 }finally{globalThis.fetch=old}
});

test('paid receipts include accepted refund policy; pending orders cannot email or download',async()=>{
 const env={LONGSTAY_DB:d1(),RESEND_API_KEY:'test'},jobs=[],calls=[],old=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{calls.push(JSON.parse(opts.body));return Response.json({id:'mock'})};
 const call=(path,body)=>guestShop(req(path,body),env,{waitUntil:p=>jobs.push(p)},async()=>true);
 try{
 const x=await (await call('checkout',order)).json();assert.match(x.id,/^[0-9a-f-]{36}$/);await Promise.all(jobs.splice(0));
 const pdfPath='receipt/pdf?order='+x.id, emailBody={order:x.id,email:'test@example.com'};
 assert.equal((await call(pdfPath)).status,409);assert.equal((await call('receipt/email',emailBody)).status,409);
 assert.equal((await call('admin/verify',{id:x.id})).status,200);await Promise.all(jobs.splice(0));
 const status=await (await call('status?order='+x.id)).json();assert.equal(status.status,'paid');assert.equal(status.method,'payid');
 const pdf=await call(pdfPath);assert.equal(pdf.status,200);assert.equal(pdf.headers.get('Content-Type'),'application/pdf');assert.match(pdf.headers.get('Content-Disposition'),/attachment/);
 const bytes=await pdf.arrayBuffer();const document=await PDFDocument.load(bytes);assert.ok(document.getPageCount()>=1);
 const r=await call('receipt/email',emailBody);assert.equal(r.status,200);assert.deepEqual(await r.json(),{sent:true,queued:false});assert.deepEqual(calls.at(-1).to,['test@example.com']);assert.match(calls.at(-1).text,/REFUND POLICY/);assert.match(calls.at(-1).text,/A 5% admin fee applies\./);assert.match(calls.at(-1).text,/Australian Consumer Law/);assert.match(calls.at(-1).text,/Amount paid: AUD 14.00/);
 const count=calls.length;await call('receipt/email',emailBody);assert.equal(calls.length,count);assert.equal((await call('receipt/email',{...emailBody,email:'bad'})).status,400);assert.equal((await call('receipt/email',{...emailBody,email:'other@example.com'})).status,200);assert.equal((await call('receipt/email',{...emailBody,email:'third@example.com'})).status,200);assert.equal((await call('receipt/email',{...emailBody,email:'fourth@example.com'})).status,429);
 const legacy=await (await call('checkout',order)).json();await env.LONGSTAY_DB.prepare('UPDATE shop_order_policy SET version=? WHERE order_id=?').bind('2026-12-27-v2',legacy.id).run();await Promise.all(jobs.splice(0));await call('admin/verify',{id:legacy.id});await Promise.all(jobs.splice(0));await call('receipt/email',{order:legacy.id,email:'legacy@example.com'});assert.match(calls.at(-1).text,/minimum 10% administration fee/);
 await env.LONGSTAY_DB.prepare('UPDATE shop_order_policy SET version=? WHERE order_id=?').bind('2026-12-31-v3',legacy.id).run();await call('receipt/email',{order:legacy.id,email:'legacy2@example.com'});assert.match(calls.at(-1).text,/minimum 10% admin fee/);
 }finally{globalThis.fetch=old}
});

test('short order references use first name and retry on collision',async()=>{
 assert.equal(orderReference('Brian Nguyen',new Uint8Array([0,1,2,3])),'BRIANABCD');
 assert.equal(orderReference('Đặng Văn',new Uint8Array([0,1,2,3])),'DANGABCD');
 assert.equal(orderReference('Christopher',new Uint8Array([0,1,2,3])),'CHRISABCD');
 assert.equal(orderReference('李 明',new Uint8Array([0,1,2,3])),'GUESTABCD');
 const db=d1(),prepare=db.prepare;let attempts=0;
 db.prepare=sql=>{
  const stmt=prepare(sql);
  if(!sql.includes('ON CONFLICT(ref) DO NOTHING'))return stmt;
  return {...stmt,bind:(...args)=>{const bound=stmt.bind(...args);return {...bound,run:async()=>{attempts++;if(attempts===1)return {meta:{changes:0}};return bound.run()}}}};
 };
 const env={LONGSTAY_DB:db,RESEND_API_KEY:'test'},jobs=[],old=globalThis.fetch;globalThis.fetch=async()=>Response.json({id:'mock'});
 try{const r=await guestShop(req('checkout',order),env,{waitUntil:p=>jobs.push(p)},async()=>true);assert.equal(r.status,200);const o=await r.json();assert.match(o.ref,/^TEST[A-HJ-NP-Z2-9]{4}$/);assert.equal(attempts,2);await Promise.all(jobs);assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM shop_orders').first()).count,1);assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM shop_order_policy').first()).count,1)}finally{globalThis.fetch=old}
});
