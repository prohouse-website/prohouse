// Stay extras: isolated tables in the existing D1 binding, owner auth shared with rental.
const PAYID='hi@prohouse.com.au';
import {REFUND_POLICY_VERSION,receiptText,receiptPdf} from './guest-shop-receipt.js';
const seeds=[
 ['amenities','Bathroom amenity set','Mini shampoo, body wash and toilet roll.',500,'Amenities'],
 ['towel','Fresh towel set','One fresh bath towel and one bath mat.',1000,'Amenities'],
 ['bathroom','Bathroom touch-up','A refresh of your private bathroom.',5500,'Housekeeping'],
 ['room','Full bedroom & bathroom clean','Housekeeping for your bedroom and private bathroom.',9900,'Housekeeping']
];
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const err=(error,status=400)=>json({error},status);
const clean=(v,n=200)=>typeof v==='string'?v.trim().slice(0,n):'';
const cash=n=>'AUD '+(n/100).toFixed(2);
const now=()=>new Date().toISOString();
const enabledStripe=(e,origin)=>!!(e.STRIPE_SECRET_KEY&&e.SHOP_STRIPE_WEBHOOK_SECRET&&(origin==='https://www.prohouse.com.au'||e.STRIPE_SECRET_KEY.startsWith('sk_test_')));
const refAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function orderReference(guest,random=crypto.getRandomValues(new Uint8Array(2))){
 const first=String(guest).trim().split(/\s+/)[0]||'';
 const prefix=first.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[Đđ]/g,'D').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5)||'GUEST';
 return prefix+Array.from(random,b=>refAlphabet[b&31]).join('');
}
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,60}$/.test(v);
const requestBody=async req=>{const raw=await req.text();if(raw.length>16000)throw Error('Request too large');return JSON.parse(raw)};
async function setup(db){
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS shop_services (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, cents INTEGER NOT NULL, category TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)'),
  db.prepare('CREATE TABLE IF NOT EXISTS shop_orders (id TEXT PRIMARY KEY, ref TEXT UNIQUE NOT NULL, guest TEXT NOT NULL, email TEXT NOT NULL, room TEXT NOT NULL, requested_date TEXT NOT NULL, booking TEXT NOT NULL, notes TEXT NOT NULL, items TEXT NOT NULL, subtotal INTEGER NOT NULL, total INTEGER NOT NULL, method TEXT NOT NULL, status TEXT NOT NULL, stripe_session TEXT, created TEXT NOT NULL, paid_at TEXT)'),
  db.prepare('CREATE TABLE IF NOT EXISTS shop_blackouts (day TEXT PRIMARY KEY, created TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS shop_migrations (id TEXT PRIMARY KEY)'),
  db.prepare('CREATE TABLE IF NOT EXISTS shop_order_policy (order_id TEXT PRIMARY KEY, version TEXT NOT NULL, accepted_at TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS shop_mail (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, stage TEXT NOT NULL, recipient TEXT NOT NULL, sent_at TEXT)')
 ]);
 // Seed once only; removed items remain inactive rather than being restored.
 await db.batch([
  ...seeds.map(s=>db.prepare('INSERT OR IGNORE INTO shop_services (id,name,description,cents,category) VALUES (?,?,?,?,?)').bind(...s)),
  db.prepare("UPDATE shop_services SET name='Fresh towel set',description='One fresh bath towel and one bath mat.' WHERE id='towel' AND name='Fresh towel' AND description='One freshly laundered bath towel.' AND NOT EXISTS (SELECT 1 FROM shop_migrations WHERE id='towel-set-v1')"),
  db.prepare("INSERT OR IGNORE INTO shop_migrations (id) VALUES ('towel-set-v1')")
 ]);
}
export function totalFor(items,method){return items.reduce((sum,i)=>sum+(i.cents-(method==='payid'?Math.min(300,Math.max(0,i.cents-1)):0))*i.qty,0)}
export function validateOrder(body,services){
 const guest=clean(body.guest,120),email='',room=clean(body.room,20),date='';
 if(!guest||!['1','2','3'].includes(room))throw Error('Enter your name and room.');
 if(body.refundPolicyAccepted!==REFUND_POLICY_VERSION)throw Error('Please refresh the page and agree to the current refund policy before payment.');
 if(!['stripe','payid'].includes(body.method)||!Array.isArray(body.items)||!body.items.length||body.items.length>25)throw Error('Choose a service and payment method.');
 const seen=new Set();
 const items=body.items.map(i=>{
  const s=services.find(s=>s.id===i.id&&s.active);
  if(!s||seen.has(i.id)||!Number.isInteger(i.qty)||i.qty<1||i.qty>10)throw Error('A service or quantity is no longer available.');
  seen.add(i.id);return {id:s.id,name:s.name,cents:s.cents,qty:i.qty};
 });
 const subtotal=items.reduce((t,i)=>t+i.cents*i.qty,0);
 if(subtotal<100||subtotal>1000000)throw Error('Order amount is outside the permitted range.');
 return {guest,email,room,date,booking:'',notes:'',items,subtotal,total:totalFor(items,body.method),method:body.method};
}
async function enqueue(db,o,stage){
 await db.batch([PAYID,o.email].filter(Boolean).map((recipient,i)=>db.prepare('INSERT OR IGNORE INTO shop_mail (id,order_id,stage,recipient) VALUES (?,?,?,?)').bind(o.id+'-'+stage+'-'+i,o.id,stage,recipient)));
}
async function deliver(env,orderId){
 if(!env.RESEND_API_KEY)return;
 const db=env.LONGSTAY_DB;
 const q='SELECT * FROM shop_mail WHERE sent_at IS NULL'+(orderId?' AND order_id=?':'')+' LIMIT 50';
 const stmt=db.prepare(q);
 const {results}=await (orderId?stmt.bind(orderId):stmt).all();
 for(const m of results){
  const o=await db.prepare('SELECT * FROM shop_orders WHERE id=?').bind(m.order_id).first();
  if(!o)continue;
  const paid=m.stage==='paid',owner=m.id.endsWith('-0');
  const lines=JSON.parse(o.items).map(i=>i.qty+' × '+i.name+' — '+cash(i.qty*i.cents));
  const receipt=m.stage==='receipt';
  if(receipt&&o.status!=='paid')continue;
  if(receipt){o.policy_version=(await db.prepare('SELECT version FROM shop_order_policy WHERE order_id=?').bind(o.id).first())?.version;}
  const text=receipt?receiptText(o):[paid?'Payment confirmed. Your service request has been received. Service timing is subject to availability.':'Order received. Payment is awaiting verification. Service timing is subject to availability.', 'Order: '+o.ref,'Guest: '+o.guest,...(o.email?['Email: '+o.email]:[]),'Room: '+o.room,...(o.requested_date?['Requested date: '+o.requested_date]:[]),...lines,'Subtotal: '+cash(o.subtotal),...(o.method==='payid'?['PayID discount: -'+cash(o.subtotal-o.total)]:[]),'Total: '+cash(o.total),...(paid?['Amount paid: '+cash(o.total),'Balance due: AUD 0.00']:[]), 'Payment: '+(o.method==='payid'?'PayID':'Card'),...(!paid?['PayID: '+PAYID,'Use '+o.ref+' as your transfer reference. The service is not confirmed until the PayID payment has been received and cleared in our bank account.']:[]),...(owner?['Manage orders: https://www.prohouse.com.au/operations/shop/']:[]),'ProHouse Australia'].join('\n');
  try{
   const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'guest-shop-'+m.id},body:JSON.stringify({from:'ProHouse Australia <no-reply@prohouse.com.au>',to:[m.recipient],reply_to:PAYID,subject:(receipt?'Payment receipt':paid?(owner?'Payment confirmed':'Invoice – payment confirmed'):'PayID order pending')+' | '+o.ref,text}),signal:AbortSignal.timeout(8000)});
   if(r.ok)await db.prepare('UPDATE shop_mail SET sent_at=? WHERE id=?').bind(now(),m.id).run();
  }catch(e){console.warn('Shop email delivery deferred',e.name);}
 }
}
export async function retryShopMail(env){
 if(!env.LONGSTAY_DB)return;
 // Do not initialise the shop from scheduled jobs; the guest/admin route does that.
 try{await deliver(env)}catch(e){if(!String(e.message).includes('no such table'))console.warn('Shop email retry',e.message);}
}
export async function verifyStripeSignature(raw,header,secret,at=Date.now()){
 if(!header||!secret)return false;
 const parts=header.split(',').map(x=>x.split('='));
 const t=parts.find(([k])=>k==='t')?.[1];
 if(!/^\d+$/.test(t||'')||Math.abs(at/1000-Number(t))>300)return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(t+'.'+raw))),b=>b.toString(16).padStart(2,'0')).join('');
 return parts.some(([k,v])=>{if(k!=='v1'||v?.length!==sig.length)return false;let diff=0;for(let i=0;i<sig.length;i++)diff|=v.charCodeAt(i)^sig.charCodeAt(i);return diff===0});
}
async function paidOrder(db,o){
 await db.batch([
  db.prepare("UPDATE shop_orders SET status='paid',paid_at=? WHERE id=? AND status IN ('awaiting_payment','stripe_pending')").bind(now(),o.id),
  ...[PAYID,o.email].filter(Boolean).map((recipient,i)=>db.prepare("INSERT OR IGNORE INTO shop_mail (id,order_id,stage,recipient) SELECT ?,id,'paid',? FROM shop_orders WHERE id=? AND status='paid'").bind(o.id+'-paid-'+i,recipient,o.id))
 ]);
 const fresh=await db.prepare('SELECT * FROM shop_orders WHERE id=?').bind(o.id).first();
 return fresh;
}
export async function guestShop(req,env,ctx,authorise){
 const url=new URL(req.url),path=url.pathname.replace('/api/shop/',''),method=req.method,db=env.LONGSTAY_DB;
 if(!db)return err('Shop is unavailable.',503);
 const admin=path.startsWith('admin/');
 if(admin&&!await authorise())return err('Sign in required.',403);
 if(path!=='stripe/webhook'&&method!=='GET'&&req.headers.get('Origin')!==url.origin)return err('Origin not allowed.',403);
 try{
  await setup(db);
  if(path==='catalogue'&&method==='GET'){
   const {results}=await db.prepare('SELECT id,name,description,cents,category,active FROM shop_services WHERE active=1 ORDER BY category,name').all();
   return json({services:results,stripe:enabledStripe(env,url.origin),payid:!!env.RESEND_API_KEY});
  }
  if(path==='checkout'&&method==='POST'){
   if(!env.RESEND_API_KEY)return err('Ordering is temporarily unavailable.',503);
   if(env.LONGSTAY_FORM_LIMIT&&!(await env.LONGSTAY_FORM_LIMIT.limit({key:'shop:'+ (req.headers.get('CF-Connecting-IP')||'unknown')})).success)return err('Too many attempts. Try again shortly.',429);
   const b=await requestBody(req);
   const {results}=await db.prepare('SELECT * FROM shop_services WHERE active=1').all();
   let data;try{data=validateOrder(b,results)}catch(e){return err(e.message)}
   if(data.method==='stripe'&&!enabledStripe(env,url.origin))return err('Card payments are not available yet.',503);
   const id=crypto.randomUUID();let ref='',inserted=false;
   const status=data.method==='payid'?'awaiting_payment':'stripe_pending';
   for(let attempt=0;attempt<20&&!inserted;attempt++){
    ref=orderReference(data.guest,crypto.getRandomValues(new Uint8Array(attempt<16?2:3)));
    const result=await db.batch([db.prepare('INSERT INTO shop_orders (id,ref,guest,email,room,requested_date,booking,notes,items,subtotal,total,method,status,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ref) DO NOTHING').bind(id,ref,data.guest,data.email,data.room,data.date,data.booking,data.notes,JSON.stringify(data.items),data.subtotal,data.total,data.method,status,now()),db.prepare('INSERT INTO shop_order_policy (order_id,version,accepted_at) SELECT id,?,? FROM shop_orders WHERE id=?').bind(b.refundPolicyAccepted,now(),id)]);
    inserted=!!result[0].meta.changes;
   }
   if(!inserted)return err('Unable to create a unique order reference. Please try again.',503);
   if(data.method==='payid'){
    const o={...data,id,ref};await enqueue(db,o,'pending');
    ctx?.waitUntil?.(deliver(env,id));
    return json({id,ref,total:data.total,payid:PAYID,status});
   }
   const p=new URLSearchParams({mode:'payment',success_url:url.origin+'/G015262/shop/?order='+id,cancel_url:url.origin+'/G015262/shop/?cancelled=1',client_reference_id:id,'metadata[shop_order_id]':id,'payment_method_types[0]':'card'});
   data.items.forEach((i,n)=>{const k='line_items['+n+']';p.set(k+'[quantity]',i.qty);p.set(k+'[price_data][currency]','aud');p.set(k+'[price_data][unit_amount]',i.cents);p.set(k+'[price_data][product_data][name]',i.name)});
   const r=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'shop-'+id},body:p,signal:AbortSignal.timeout(15000)});
   if(!r.ok)return err('Card checkout is temporarily unavailable. No payment has been confirmed.',502);
   const session=await r.json();
   if(!session.id||!session.url)return err('Card checkout is temporarily unavailable.',502);
   await db.prepare('UPDATE shop_orders SET stripe_session=? WHERE id=?').bind(session.id,id).run();
   return json({url:session.url});
  }
  if(path==='stripe/webhook'&&method==='POST'){
   const raw=await req.text();
   if(!await verifyStripeSignature(raw,req.headers.get('Stripe-Signature'),env.SHOP_STRIPE_WEBHOOK_SECRET))return err('Invalid signature.',400);
   const event=JSON.parse(raw),s=event.data?.object;
   if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)||s?.payment_status!=='paid'||!s.metadata?.shop_order_id)return json({received:true});
   const o=await db.prepare('SELECT * FROM shop_orders WHERE id=?').bind(s.metadata.shop_order_id).first();
   if(!o||o.method!=='stripe'||s.id!==o.stripe_session||s.amount_total!==o.total||s.currency!=='aud'||s.client_reference_id!==o.id)return err('Order mismatch.',400);
   await paidOrder(db,o);ctx?.waitUntil?.(deliver(env,o.id));return json({received:true});
  }
  if(path==='status'&&method==='GET'){
   const id=url.searchParams.get('order');if(!/^[0-9a-f-]{36}$/.test(id||''))return err('Invalid order.',400);
   const o=await db.prepare('SELECT ref,status,total,method FROM shop_orders WHERE id=?').bind(id).first();
   return o?json(o):err('Order not found.',404);
  }
  if((path==='receipt/pdf'&&method==='GET')||(path==='receipt/email'&&method==='POST')){
   const body=method==='POST'?await requestBody(req):null,id=body?.order||url.searchParams.get('order');
   if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))return err('Invalid order.',400);
   const o=await db.prepare('SELECT o.*,p.version AS policy_version FROM shop_orders o LEFT JOIN shop_order_policy p ON p.order_id=o.id WHERE o.id=?').bind(id).first();
   if(!o)return err('Order not found.',404);
   if(o.status!=='paid'||!o.paid_at)return err('A receipt is available after payment is confirmed.',409);
   if(path==='receipt/pdf'){
    const bytes=await receiptPdf(o);
    return new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="ProHouse-Receipt-'+o.ref+'.pdf"','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
   }
   if(!env.RESEND_API_KEY)return err('Receipt email is temporarily unavailable. You can download the PDF instead.',503);
   if(env.LONGSTAY_FORM_LIMIT&&!(await env.LONGSTAY_FORM_LIMIT.limit({key:'shop-receipt:'+(req.headers.get('CF-Connecting-IP')||'unknown')})).success)return err('Too many attempts. Try again shortly.',429);
   const email=typeof body.email==='string'?body.email.trim():'';
   if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/[\x00-\x1f\x7f]/.test(email))return err('Enter a valid email address.');
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email.toLowerCase()))),n=>n.toString(16).padStart(2,'0')).join('');
   const mailId=id+'-receipt-'+digest;
   await db.prepare("INSERT OR IGNORE INTO shop_mail (id,order_id,stage,recipient) SELECT ?,?,'receipt',? WHERE (SELECT COUNT(*) FROM shop_mail WHERE order_id=? AND stage='receipt')<3").bind(mailId,id,email,id).run();
   let mail=await db.prepare('SELECT sent_at FROM shop_mail WHERE id=?').bind(mailId).first();
   if(!mail)return err('Receipt email limit reached. Download the PDF instead.',429);
   if(!mail.sent_at){await deliver(env,id);mail=await db.prepare('SELECT sent_at FROM shop_mail WHERE id=?').bind(mailId).first();}
   return json({sent:!!mail?.sent_at,queued:!mail?.sent_at});
  }
  if(path==='admin/catalogue'&&method==='GET')return json({services:(await db.prepare('SELECT * FROM shop_services ORDER BY active DESC,category,name').all()).results});
  if(path==='admin/services'&&method==='POST'){
   const b=await requestBody(req),id=b.id||crypto.randomUUID(),name=clean(b.name,100),description=clean(b.description,400),category=clean(b.category,50);
   if(!validId(id)||!name||!description||!category||!Number.isInteger(b.cents)||b.cents<100||b.cents>100000||typeof b.active!=='boolean')return err('Enter a service name, description, category and valid AUD price.');
   await db.prepare('INSERT INTO shop_services (id,name,description,cents,category,active) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,cents=excluded.cents,category=excluded.category,active=excluded.active').bind(id,name,description,b.cents,category,b.active?1:0).run();
   return json({id});
  }
  if(path==='admin/orders'&&method==='GET'){
   const {results}=await db.prepare("SELECT * FROM shop_orders ORDER BY created DESC LIMIT 250").all();return json({orders:results});
  }
  if(path==='admin/verify'&&method==='POST'){
   const b=await requestBody(req),o=await db.prepare('SELECT * FROM shop_orders WHERE id=?').bind(clean(b.id,60)).first();
   if(!o||o.method!=='payid'||!['paid','awaiting_payment'].includes(o.status))return err('Not an eligible PayID order.',404);
   await paidOrder(db,o);ctx?.waitUntil?.(deliver(env,o.id));return json({status:'paid'});
  }
  return err('Not found.',404);
 }catch(e){console.error('Guest shop error:',e.name,e.message);return err('Shop request could not be completed. Please try again.',500);}
}
