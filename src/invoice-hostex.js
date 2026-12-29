// Private invoice lookup. Hostex credentials and all raw reservation data stay server-side.
import {hostexApi} from './guest-messages.js';
import {shouldWakeYield, sendYieldWakeup} from './yield-wakeup.js';
const ROOT='https://www.prohouse.com.au/operations/invoice/';
const EVENTS=['reservation_created','reservation_updated','reservation_cancelled','transaction_created','transaction_updated','transaction_deleted'];
const money=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000?Math.round(v*100)/100:null;
const text=(v,max=160)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const code=v=>typeof v==='string'&&/^[\w.-]{1,100}$/.test(v);
const iso=n=>new Date(n).toISOString().slice(0,10);
const DAY=86400000;
const channels={'booking.com':'Booking.com',agoda:'Agoda',airbnb:'Airbnb',expedia:'Expedia',vrbo:'Vrbo','trip.com':'Trip.com',booking_site:'Direct',hostex_direct:'Direct'};
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
const safeError=e=>e?.message?.startsWith('Hostex ')?e.message.replace('inbox','invoice portal'):'Hostex lookup failed. Try again or enter the invoice manually.';
function channel(r){return channels[r.channel_type]||text(r.channel_type,100);}
function summary(r){
 const booker=Array.isArray(r.guests)?r.guests.find(g=>g.is_booker):null;
 return {code:text(r.reservation_code,100),reference:text(r.channel_id,100)||text(r.reservation_code,100),guest:text(r.guest_name)||text(booker?.name),email:text(r.guest_email,180)||text(booker?.email,180),checkin:date(r.check_in_date)?r.check_in_date:'',checkout:date(r.check_out_date)?r.check_out_date:'',channel:channel(r),status:text(r.status,40),property:Number.isInteger(r.property_id)?r.property_id:null};
}
function detailRows(r){
 const rates=r.rates;
 if(!rates||typeof rates!=='object')return [];
 // The API represents rate breakdowns as typed entries. Only recognised typed rows are consumed.
 for(const rows of [rates.details,rates.rate_details,rates.rate_items,rates.items,rates.breakdown]){
  if(Array.isArray(rows)&&rows.every(x=>x&&typeof x==='object'&&typeof x.type==='string'))return rows;
 }
 return [];
}
function detailValue(row){return money(row.amount??row.total_amount??row.value);}
function sumTypes(rows,types,absolute=false){
 const matching=rows.filter(x=>types.includes(x.type));
 if(!matching.length)return null;
 const values=matching.map(detailValue);
 if(values.some(x=>x===null))return null;
 const result=money(values.reduce((sum,x)=>sum+(absolute?Math.abs(x):x),0));
 return result!==null&&result>=0?result:null;
}
const feeName=v=>/^(?:card processing fees?|credit card fees?|card fees?|credit card processing fees?|payment processing fees?|payment service fees?|payment handling fees?|stripe fees?|stripe processing fees?|card charges?|credit card charges?|card surcharges?|credit card surcharges?|merchant fees?|merchant processing fees?)$/i.test(text(v).replace(/[-_]/g,' '));
const cardMethod=v=>/^(?:credit card|debit card|card|stripe|visa|mastercard|master card|american express|amex|stripe credit card|stripe card|credit card \(stripe\)|debit card \(stripe\))$/i.test(text(v).replace(/[-_]/g,' '));
function transactionTotals(rows,codeValue){
 const relevant=rows.filter(r=>r.reservation_code===codeValue&&r.currency==='AUD'&&r.status==='paid'&&money(r.amount)!==null&&r.amount>=0);
 const fees=relevant.filter(r=>r.direction==='expense'&&feeName(r.item_name));
 const cardIncome=relevant.filter(r=>r.direction==='income'&&r.item_id===22&&cardMethod(r.payment_method_name));
 const sum=xs=>xs.length?money(xs.reduce((a,r)=>a+r.amount,0)):null;
 return {cardFee:sum(fees),cardPaid:sum(cardIncome)};
}
export function normaliseBooking(rows,transactions=null){
 if(!rows.length||rows.some(r=>r.status!=='accepted'))throw Error('Hostex reservation is not confirmed. Check its status before issuing an invoice.');
 const first=summary(rows[0]),warnings=[];
 if(rows.some(r=>r.rates?.rate?.currency!=='AUD'||(r.rates?.commission?.currency&&r.rates.commission.currency!=='AUD')))throw Error('Hostex does not report AUD for every stay. This AUD-only invoice cannot import that booking.');
 // Multi-room reservations have order-level transactions/payment fields; never sum the latter twice.
 if(rows.some(r=>r.check_in_date!==first.checkin||r.check_out_date!==first.checkout||channel(r)!==first.channel))throw Error('Hostex booking includes different stay dates or channels. Prepare separate invoices manually.');
 const stays=rows.map(r=>r.stay_code);
 if(rows.length>1&&(stays.some(s=>!code(s))||new Set(stays).size!==stays.length))throw Error('Hostex booking contains duplicate or unrecognised stays.');
 const breakdown=rows.map(r=>detailRows(r).filter(d=>d.currency==='AUD'));
 const accommodation=breakdown.map(ds=>sumTypes(ds,['ACCOMMODATION','HOUSE_EXTENSION_FEE']));
 const commission=rows.map((r,i)=>{const actual=money(r.rates?.commission?.amount);return actual!==null&&r.rates.commission.currency==='AUD'?Math.abs(actual):sumTypes(breakdown[i],['HOST_SERVICE_FEE'],true)});
 const gross=rows.map(r=>money(r.rates?.rate?.amount));
 const sum=xs=>xs.every(v=>v!==null)?money(xs.reduce((a,b)=>a+b,0)):null;
 const roomRate=sum(accommodation),grossRate=sum(gross);
 const amount=roomRate??grossRate,commissionAmount=sum(commission);
 if(roomRate===null&&grossRate!==null)warnings.push('Nightly-rate breakdown unavailable. Imported the gross stay rate (which can include other charges); verify the accommodation amount.');
 if(amount===null)warnings.push('Accommodation breakdown unavailable; check the room rate in Hostex.');
 if(commissionAmount===null)warnings.push('Actual commission unavailable; confirm the commission manually (the default is not an actual fee).');
 const other=breakdown.flat().filter(x=>!['ACCOMMODATION','HOUSE_EXTENSION_FEE','HOST_SERVICE_FEE'].includes(x.type)&&detailValue(x)!==0);
 if(other.length)warnings.push('Hostex has other rate components (e.g. cleaning, tax or adjustments). Review the original booking total before sending.');
 if(!first.email)warnings.push('No guest email supplied; enter or verify the address before sending.');
 const payment=rows[0].payment?.currency==='AUD'?money(rows[0].payment?.received_amount):null;
 const card=transactions?transactionTotals(transactions,first.code):{cardFee:null,cardPaid:null};
 const typedCard=breakdown.flat().filter(d=>d.type==='OTHER_EXPENSES'&&feeName(d.description));
 if(typedCard.length){
  const detailFee=sum(typedCard.map(d=>detailValue(d)===null?null:Math.abs(detailValue(d))));
  if(card.cardFee===null)card.cardFee=detailFee;
  else if(detailFee!==null&&detailFee!==card.cardFee)warnings.push('Card fee is recorded differently in the rate breakdown and expense records. Verify before sending.');
 }
 if(card.cardFee===null)warnings.push('No identified card-processing expense was returned; verify the fee or leave the line blank.');
 if(card.cardPaid===null)warnings.push('No identified paid card transaction was returned. Hostex recorded receipts may be payouts, not guest card charges.');
 if(!transactions)warnings.push('Financial transactions could not be loaded; reservation details are still available.');
 return {...first,amount,grossRate,commissionAmount,cardFee:card.cardFee,cardPaid:card.cardPaid,receivedAmount:payment!==null&&payment>=0?payment:null,stayCount:rows.length,warnings};
}
async function lookupTransactions(env,rows,api){
 // Use a bounded date range from booking creation through today, allowing prepaid and recently settled stays.
 const r=rows[0],start=iso(Math.min(Date.parse(r.booked_at)||Date.now(),Date.parse(r.check_in_date)||Date.now(),Date.now())-30*DAY),end=iso(Date.now());
 const result=[];let current=Date.parse(start);const stop=Date.parse(end);
 if(stop-current>3*366*DAY)return null;
 for(;current<=stop;current+=366*DAY){
  const last=Math.min(current+365*DAY,stop);
  for(let offset=0;offset<500;offset+=100){
   const q=new URLSearchParams({reservation_code:r.reservation_code,start_date:iso(current),end_date:iso(last),limit:'100',offset:String(offset),currency:'AUD'});
   const data=await api(env,'/transactions?'+q);
   if(!Array.isArray(data?.transactions))return null;
   result.push(...data.transactions);
   if(data.transactions.length<100)break;
   if(offset===400)return null;
  }
 }
 return [...new Map(result.map(r=>[r.id,r])).values()];
}
async function state(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS invoice_hostex_state (id INTEGER PRIMARY KEY CHECK(id=1), webhook_id INTEGER, secret_hash TEXT, attempted_at INTEGER NOT NULL DEFAULT 0, health TEXT NOT NULL DEFAULT \'not connected\', last_event_id TEXT, last_event_at INTEGER, api_check TEXT)').run();
 await db.prepare('INSERT OR IGNORE INTO invoice_hostex_state(id) VALUES (1)').run();
 return db.prepare('SELECT * FROM invoice_hostex_state WHERE id=1').first();
}
async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('')}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
/** One-time production provisioning, with a D1 claim to avoid duplicate registrations. */
export async function ensureInvoiceWebhook(env,api=hostexApi){
 if(env.INVOICE_HOSTEX_WEBHOOK_ENABLED!=='true'||!env.LONGSTAY_DB||!env.HOSTEX_ACCESS_TOKEN)return;
 const db=env.LONGSTAY_DB,s=await state(db);
 if(s.secret_hash||Date.now()-s.attempted_at<3600000)return;
 const claim=await db.prepare('UPDATE invoice_hostex_state SET attempted_at=?,health=? WHERE id=1 AND secret_hash IS NULL AND attempted_at=?').bind(Date.now(),'connecting',s.attempted_at).run();
 if(!claim.meta.changes)return;
 try{
  // Record only API health and a shape of the rates object, never booking values or identity fields.
  try{
   const sample=await api(env,'/reservations?limit=1');
   const rates=sample?.reservations?.[0]?.rates;
   await db.prepare('UPDATE invoice_hostex_state SET api_check=? WHERE id=1').bind(JSON.stringify({ok:Array.isArray(sample?.reservations),hasRate:rates?.rate?.currency==='AUD'&&money(rates?.rate?.amount)!==null,hasCommission:rates?.commission?.currency==='AUD'&&money(rates?.commission?.amount)!==null})).run();
  }catch{await db.prepare('UPDATE invoice_hostex_state SET api_check=? WHERE id=1').bind('{"ok":false}').run()}
  const existing=await api(env,'/webhooks');
  if(!Array.isArray(existing?.webhooks))throw Error('Unrecognised webhook list');
  if(existing.webhooks.some(w=>w.url===ROOT+'hostex/webhook')){
   await db.prepare('UPDATE invoice_hostex_state SET health=? WHERE id=1').bind('callback already exists; remove only the invoice callback in Hostex and retry').run();return;
  }
  const result=await api(env,'/webhooks',{url:ROOT+'hostex/webhook',events:EVENTS});
  if(!Number.isInteger(result?.id)||typeof result?.secret_token!=='string'||result.secret_token.length<16)throw Error('Incomplete webhook response');
  await db.prepare('UPDATE invoice_hostex_state SET webhook_id=?,secret_hash=?,health=? WHERE id=1').bind(result.id,await digest(result.secret_token),'connected').run();
 }catch{await db.prepare('UPDATE invoice_hostex_state SET health=? WHERE id=1').bind('setup unsuccessful; API lookup still available').run();}
}
export async function invoiceWebhook(request,env,ctx){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.url!==ROOT+'hostex/webhook'||env.INVOICE_HOSTEX_WEBHOOK_ENABLED!=='true'||!env.LONGSTAY_DB)return json({error:'Forbidden'},403);
 const token=request.headers.get('Hostex-Webhook-Secret-Token');
 if(!token||token.length>512)return json({error:'Forbidden'},403);
 const s=await state(env.LONGSTAY_DB);
 if(!equal(await digest(token),s.secret_hash))return json({error:'Forbidden'},403);
 const reader=request.body?.getReader();if(!reader)return json({error:'Missing payload'},400);
 let size=0;const parts=[];for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024){await reader.cancel();return json({error:'Payload too large'},413)}parts.push(value);}
 let payload;try{const bytes=new Uint8Array(size);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length}payload=JSON.parse(new TextDecoder().decode(bytes))}catch{return json({error:'Invalid payload'},400)}
 if(EVENTS.includes(payload?.event)&&typeof payload.event_id==='string'&&/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(payload.event_id)){
  // Only an opaque change revision is retained, never the guest payload.
  await env.LONGSTAY_DB.prepare('UPDATE invoice_hostex_state SET last_event_id=?,last_event_at=? WHERE id=1 AND (last_event_id IS NULL OR last_event_id<>?)').bind(payload.event_id,Date.now(),payload.event_id).run();
  if (shouldWakeYield(payload,env)) {
   // The existing callback authenticated Hostex above. Never pass booking data to email or logs.
   const job=sendYieldWakeup(payload,env).catch(() => console.warn('ProHouse yield wake-up delivery failed'));
   if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
  }
 }
 return json({ok:true});
}
export async function invoiceHostex(request,env,api=hostexApi){
 const url=new URL(request.url),action=url.pathname.split('/').at(-1),p=url.searchParams;
 if(action==='status'){
  if(!env.LONGSTAY_DB||env.INVOICE_HOSTEX_WEBHOOK_ENABLED!=='true')return json({configured:!!env.HOSTEX_ACCESS_TOKEN,webhook:'not enabled'});
  try{const s=await state(env.LONGSTAY_DB);return json({configured:!!env.HOSTEX_ACCESS_TOKEN,webhook:s.health,revision:s.last_event_id,lastEventAt:s.last_event_at})}catch{return json({configured:!!env.HOSTEX_ACCESS_TOKEN,webhook:'status unavailable'})}
 }
 if(!env.HOSTEX_ACCESS_TOKEN)return json({error:'Hostex access token is not configured.'},503);
 try{
  if(action==='bookings'){
   const start=p.get('start')||iso(Date.now()-30*DAY),end=p.get('end')||iso(Date.now()+30*DAY),ref=p.get('reference')||'',offset=Number(p.get('offset')||0);
   if(!date(start)||!date(end)||start>end||!Number.isInteger(offset)||offset<0||offset>10000||(ref&&!code(ref)))return json({error:'Enter a valid date range or booking reference.'},400);
   const q=new URLSearchParams({limit:'100',offset:String(offset),status:'accepted',order_by:'booked_at',start_check_out_date:start,end_check_out_date:end});
   if(ref){q.set('reservation_code',ref);q.delete('start_check_out_date');q.delete('end_check_out_date')}
   let data;try{data=await api(env,'/reservations?'+q)}catch(e){if(!ref&&e?.message?.includes('API 400')&&(Date.parse(end)-Date.parse(start))>60*DAY)return json({error:'Hostex rejected this date range. Try a range of 60 days or less, or enter a booking reference.'},400);throw e}
   if(ref&&Array.isArray(data?.reservations)&&!data.reservations.length){q.delete('reservation_code');q.set('channel_id',ref);data=await api(env,'/reservations?'+q)}
   if(!Array.isArray(data?.reservations))throw Error('bad response');
   // One option per order, no email or sensitive guest identity document fields in the booking list.
   const bookings=[...new Map(data.reservations.filter(r=>r.status==='accepted'&&code(r.reservation_code)).map(r=>{const {email,...s}=summary(r);return [s.code,s]})).values()];
   return json({bookings,hasMore:data.reservations.length===100});
  }
  if(action==='booking'){
   const reservation=p.get('code');if(!code(reservation))return json({error:'Select a valid booking.'},400);
   const data=await api(env,'/reservations?'+new URLSearchParams({reservation_code:reservation,limit:'100'}));
   if(!Array.isArray(data?.reservations))throw Error('bad response');
   const rows=data.reservations.filter(r=>r.reservation_code===reservation);
   if(!rows.length)return json({error:'Booking not found in Hostex.'},404);
   if(rows.length>=100)return json({error:'This booking has too many rooms to import safely.'},409);
   let tx=null;try{tx=await lookupTransactions(env,rows,api)}catch{}
   return json({booking:normaliseBooking(rows,tx)});
  }
  return json({error:'Not found'},404);
 }catch(e){return json({error:safeError(e)},502)}
}
