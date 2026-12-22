import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes,webcrypto} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {PDFDocument} from 'pdf-lib';
import {invoicePortal} from '../src/invoice-portal.js';
import {sendInvoice, validateInvoice} from '../src/invoice-email.js';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const invoice={number:'PH-20261222-TEST',issue:'2026-12-22',guest:'Nguyễn Văn An',email:'guest@example.com',billTo:'Agoda for the stay of Nguyễn Văn An',checkin:'2026-12-22',checkout:'2026-12-24',channel:'Agoda',reference:'ABC123',amount:100,commission:15.5,gst:10,basis:'exclusive',treatment:'add',doctype:'Invoice',showCommission:false,includePromo:true};
const env={RESEND_API_KEY:'test-only',LONGSTAY_FORM_LIMIT:{limit:async()=>({success:true})}};
function crc32(buf){let n=0xffffffff;for(const b of buf){n^=b;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)}return(n^0xffffffff)>>>0}
function chunk(type,data){const t=Buffer.from(type),out=Buffer.alloc(12+data.length);out.writeUInt32BE(data.length);t.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc32(Buffer.concat([t,data])),8+data.length);return out}
const w=1785,h=2526,head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;
const pixels=Buffer.alloc((w*3+1)*h);const image='data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
const post=(data,headers={})=>new Request('https://www.prohouse.com.au/operations/invoice/send',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://www.prohouse.com.au','Sec-Fetch-Site':'same-origin',...headers},body:JSON.stringify(data)});

test('invoice email attaches a valid A4 PDF, fixed BCC, sender name, reply address, safe subject and correct amount',async()=>{
 let calls=[];
 const provider=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({id:'mock-email-id'}),{status:200})};
 const result=await sendInvoice(post({invoice,image}),env,provider);assert.equal(result.status,200);assert.equal((await result.json()).ok,true);
 const payload=JSON.parse(calls[0].options.body);
 assert.equal(calls[0].url,'https://api.resend.com/emails');
 assert.deepEqual(payload.to,['guest@example.com']);assert.deepEqual(payload.bcc,['hi@prohouse.com.au']);assert.equal(payload.cc,undefined);assert.equal(payload.from,'ProHouse Australia <no-reply@prohouse.com.au>');assert.equal(payload.reply_to,'hi@prohouse.com.au');assert.match(payload.text,/\$127\.05 AUD/);assert.match(payload.text,/Nguyễn Văn An/);assert.ok(payload.text.includes('Book direct. We save on commission, so you get better rates.'));assert.ok(payload.text.includes('https://www.prohouse.com.au/book/'));assert.match(payload.text,/unsubscribe in the subject line/);
 assert.equal(payload.attachments[0].filename,'PH-20261222-TEST.pdf');
 const pdf=await PDFDocument.load(Buffer.from(payload.attachments[0].content,'base64'));assert.equal(pdf.getPageCount(),1);assert.deepEqual(pdf.getPage(0).getSize(),{width:595,height:842});
 await sendInvoice(post({invoice,image}),env,provider);
 assert.equal(calls[0].options.headers['Idempotency-Key'],calls[1].options.headers['Idempotency-Key']);
});
test('invalid recipient, invoice fields or image do not call the provider',async()=>{
 let called=false;const provider=async()=>{called=true;throw Error('send should not happen')};
 for(const bad of [{...invoice,email:'guest@example.com,other@example.com'},{...invoice,billTo:''},{...invoice,checkout:'2026-12-20'},{...invoice,gst:-1}]){
  const r=await sendInvoice(post({invoice:bad,image}),env,provider);assert.equal(r.status,400)
 }
 assert.equal((await sendInvoice(post({invoice,image:'data:image/png;base64,abcd'}),env,provider)).status,400);
 assert.equal(called,false);
});
test('provider failure is not reported as successful delivery',async()=>{
 const r=await sendInvoice(post({invoice,image}),env,async()=>new Response('unavailable',{status:500}));assert.equal(r.status,502);assert.equal((await r.json()).ok,undefined);
 const limited=await sendInvoice(post({invoice,image}),{...env,LONGSTAY_FORM_LIMIT:{limit:async()=>({success:false})}},async()=>{throw Error('denied')});assert.equal(limited.status,429);
});
test('send route denies anonymous, forged, and cross-origin requests before email provider',async()=>{
 const key=randomBytes(32).toString('hex'),username='owner@example.com',password='test-password';
 const verifier=createHmac('sha256',Buffer.from(key,'hex')).update('login:'+username+'\n'+password).digest('hex');
 const configured={...env,INVOICE_CONFIG:JSON.stringify({username,key,verifier,issuer:{name:'Test Co',abn:'00 000 000 000'}})};
 assert.equal((await invoicePortal(post({invoice,image}),configured)).status,401);
 assert.equal((await invoicePortal(post({invoice,image},{Origin:'https://evil.invalid','Sec-Fetch-Site':'cross-site'}),configured)).status,403);
 assert.equal((await invoicePortal(post({invoice,image},{Cookie:'__Secure-ph-invoice=fake'}),configured)).status,401);
 assert.equal(validateInvoice(invoice).billTo,invoice.billTo);
});

test('authenticated send uses the private portal Session and sends only via the configured provider',async()=>{
 const key=randomBytes(32).toString('hex'),username='owner@example.com',password='test-only-long-password';
 const verifier=createHmac('sha256',Buffer.from(key,'hex')).update('login:'+username+'\n'+password).digest('hex');
 const configured={...env,INVOICE_CONFIG:JSON.stringify({username,key,verifier,issuer:{name:'Test Co',abn:'00 000 000 000'}})};
 const login=await invoicePortal(new Request('https://www.prohouse.com.au/operations/invoice/login',{method:'POST',headers:{Origin:'https://www.prohouse.com.au','Sec-Fetch-Site':'same-origin'},body:new URLSearchParams({username,password})}),configured);
 assert.equal(login.status,303);const Cookie=login.headers.get('Set-Cookie').split(';')[0];
 const page=await invoicePortal(new Request('https://www.prohouse.com.au/operations/invoice/',{headers:{Cookie}}),configured);
 assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'/);const html=await page.text();assert.match(html,/Send invoice/);assert.match(html,/Bill to/);
 const oldFetch=globalThis.fetch;let sent=0;
 try{
  globalThis.fetch=async(url,options)=>{sent++;const payload=JSON.parse(options.body);assert.deepEqual(payload.to,['guest@example.com']);assert.deepEqual(payload.bcc,['hi@prohouse.com.au']);assert.equal(payload.cc,undefined);assert.equal(payload.from,'ProHouse Australia <no-reply@prohouse.com.au>');return new Response(JSON.stringify({id:'mock-provider-id'}))};
  const r=await invoicePortal(post({invoice,image},{Cookie}),configured);assert.equal(r.status,200);assert.equal((await r.json()).ok,true);assert.equal(sent,1);
 }finally{globalThis.fetch=oldFetch}
});



test('ordinary invoice email has no direct booking promotion without guest marketing consent',async()=>{
 let payload;
 const r=await sendInvoice(post({invoice:{...invoice,includePromo:false},image}),env,async(url,options)=>{payload=JSON.parse(options.body);return new Response(JSON.stringify({id:'mock-no-promo'}))});
 assert.equal(r.status,200);assert.doesNotMatch(payload.text,/Book direct|\/book\/|unsubscribe in the subject line/);
});
