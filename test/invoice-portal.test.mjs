import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes,webcrypto} from 'node:crypto';
import {calculateAmounts} from '../src/invoice-calculations.js';
import {invoicePortal} from '../src/invoice-portal.js';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const key=randomBytes(32).toString('hex');
const username='owner@example.com',password='test-only-long-password';
const verifier=createHmac('sha256',Buffer.from(key,'hex')).update('login:'+username+'\n'+password).digest('hex');
const env={INVOICE_CONFIG:JSON.stringify({username,key,verifier,issuer:{name:'Example Co',abn:'00 000 000 000',address:'Sydney',email:'owner@example.com',phone:'000'}}),LONGSTAY_FORM_LIMIT:{limit:async()=>({success:true})}};
const origin='https://www.prohouse.com.au',url=origin+'/operations/invoice/';
const post=(path,body,headers={})=>new Request(url+path,{method:'POST',body:new URLSearchParams(body),headers:{Origin:origin,...headers}});
test('default extra commission and GST reconcile in cents',()=>{
 assert.deepEqual(calculateAmounts(100,15.5,10,'exclusive','add'),{cents:10000,commission:1550,gst:1155,subtotal:11550,total:12705,net:11155});
 assert.deepEqual(calculateAmounts(100,15.5,10,'inclusive','add'),{cents:10000,commission:1550,gst:1050,subtotal:10500,total:11550,net:10000});
 assert.equal(calculateAmounts(100,15.5,10,'inclusive','deduct').net,8450);
 assert.equal(calculateAmounts(123.45,0,0,'exclusive','add').total,12345);
 assert.throws(()=>calculateAmounts(100,-1,10),RangeError);
});
test('unauthenticated only sees login, config absent fails closed',async()=>{
 const r=await invoicePortal(new Request(url),env);
 const body=await r.text();
 assert.equal(r.status,200);assert.match(body,/Password/);assert.doesNotMatch(body,/Example Co|Guest email/);
 assert.equal(r.headers.get('Cache-Control'),'no-store, private, max-age=0');assert.equal(r.headers.get('Referrer-Policy'),'same-origin');
 assert.equal((await invoicePortal(new Request(url),{})).status,503);
});
test('valid password creates protected session; sign-out clears cookie; forged cookie denied',async()=>{
 const result=await invoicePortal(post('login',{username,password}),env);
 assert.equal(result.status,303);
 const raw=result.headers.get('Set-Cookie');assert.match(raw,/HttpOnly; Secure; SameSite=Strict/);
 const Cookie=raw.split(';')[0];
 const page=await invoicePortal(new Request(url,{headers:{Cookie}}),env);
 const body=await page.text();
 assert.ok(body.includes('Book direct. We save on commission, so you get better rates.'));assert.match(body,/id="includePromo" type="checkbox"/);assert.match(body,/id="vPromo" hidden/);assert.ok(body.includes('https://www.prohouse.com.au/book/'));assert.match(body,/Example Co/);assert.match(body,/Guest email/);assert.match(body,/Booking.com/);assert.match(body,/Agoda/);assert.match(body,/value="15.5"/);assert.match(body,/value="10"/);assert.match(body,/<option value="exclusive">Add GST to subtotal/);assert.match(body,/<option value="add">Add commission to guest charge/);
 assert.match(body,/<script type="module" nonce="[a-f0-9]+" src="\/assets\/invoice-browser.js"><\/script>/);assert.match(page.headers.get('Content-Security-Policy'),/script-src 'self'/);assert.doesNotMatch(body,/__name|function calculateAmounts/);
 const forged=await invoicePortal(new Request(url,{headers:{Cookie:Cookie+'0'}}),env);
 assert.doesNotMatch(await forged.text(),/Guest email/);
 const out=await invoicePortal(post('logout',{}, {Cookie}),env);
 assert.match(out.headers.get('Set-Cookie'),/Max-Age=0/);
});
test('incorrect, cross-origin and rate-limited login requests rejected',async()=>{
 assert.equal((await invoicePortal(post('login',{username,password:'wrong'}),env)).status,401);
 assert.equal((await invoicePortal(post('login',{username,password},{Origin:'https://evil.invalid'}),env)).status,403);
 assert.equal((await invoicePortal(post('login',{username,password}),{...env,LONGSTAY_FORM_LIMIT:{limit:async()=>({success:false})}})).status,429);
});

test('live preview script updates the guest invoice for Agoda and editable GST',async()=>{
 const {invoicePage}=await import('../src/invoice-ui.js');
 const body=invoicePage('nonce', {name:'Test',abn:'00 000 000 000'});
 assert.match(body,/src="\/assets\/invoice-browser.js"/);
 const initial={channel:'Booking.com',commission:'15.5',gst:'10',basis:'exclusive',treatment:'add',doctype:'Invoice'};
 const fields=new Map();
 const get=id=>{if(!fields.has(id))fields.set(id,{id,value:initial[id]||'',textContent:'',dataset:id==='paper'?{issuer:JSON.stringify({name:'Test',abn:'00 000 000 000'})}:{},checked:false,hidden:false,addEventListener(type,cb){this[type]=cb},setCustomValidity(){},reportValidity(){return true},reset(){Object.assign(this,{});for(const el of fields.values())el.value=initial[el.id]||''}});return fields.get(id)};
 const originalDocument=globalThis.document,originalWindow=globalThis.window;
 try{globalThis.document={getElementById:get};globalThis.window={addEventListener(){}};
 await import('../public/assets/invoice-browser.js');
 for(const [id,value] of Object.entries({guest:'Example Guest',email:'guest@example.com',checkin:'2026-12-22',checkout:'2026-12-24',amount:'100',channel:'Agoda'})){get(id).value=value;get('editor').input({target:get(id)})}
 assert.equal(get('vAddedLabel').textContent,'Commission payable to Agoda (15.5%)');
 assert.equal(get('billTo').value,'Agoda for the stay of Example Guest');assert.equal(get('vBillTo').textContent,'Agoda for the stay of Example Guest');
 get('billTo').value='Custom Corporate Account';get('editor').input({target:get('billTo')});assert.equal(get('vBillTo').textContent,'Custom Corporate Account');
 get('channel').value='Booking.com';get('editor').input({target:get('channel')});assert.equal(get('billTo').value,'Custom Corporate Account');get('billToReset').click();assert.equal(get('billTo').value,'Booking.com for the stay of Example Guest');
 assert.equal(get('vPromo').hidden,true);get('includePromo').checked=true;get('editor').input({target:get('includePromo')});assert.equal(get('vPromo').hidden,false);
 assert.equal(get('vTotal').textContent,'$127.05');assert.equal(get('vNights').textContent,'2 nights');
 get('gst').value='0';get('editor').input({target:get('gst')});assert.equal(get('vTotal').textContent,'$115.50');
 get('channel').value='Direct';get('editor').input({target:get('channel')});assert.equal(get('commission').value,'0');assert.equal(get('vTotal').textContent,'$100.00');
 }finally{globalThis.document=originalDocument;globalThis.window=originalWindow}
});



test('privacy-preserving native form POSTs work only when Fetch Metadata confirms the same origin',async()=>{
 for(const headers of [{Origin:'null','Sec-Fetch-Site':'same-origin'},{Origin:origin,'Sec-Fetch-Site':'same-origin'}]){
  const r=await invoicePortal(post('login',{username,password},headers),env);
  assert.equal(r.status,303);assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
 }
 for(const headers of [{Origin:'null','Sec-Fetch-Site':'cross-site'},{Origin:'null'},{Origin:'https://evil.invalid','Sec-Fetch-Site':'same-origin'},{Origin:origin,'Sec-Fetch-Site':'cross-site'}]){
  const r=await invoicePortal(post('login',{username,password},headers),env);assert.equal(r.status,403);assert.equal(r.headers.get('Set-Cookie'),null);
 }
 const req=new Request(url+'login',{method:'POST',body:new URLSearchParams({username,password}),headers:{'Sec-Fetch-Site':'same-origin'}});
 assert.equal((await invoicePortal(req,env)).status,303);
});



