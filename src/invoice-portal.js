import { invoicePage, loginPage } from './invoice-ui.js';
import { sendInvoice } from './invoice-email.js';
import { sendInspection } from './inspection-email.js';
import { invoiceHostex, invoiceWebhook } from './invoice-hostex.js';

const base='/operations/invoice/';
const cookieName='__Secure-ph-invoice';
const maxAge=8*60*60;
const enc=new TextEncoder();
const randomHex=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');
const bytesToHex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const hexToBytes=hex=>Uint8Array.from(hex.match(/../g)||[],x=>parseInt(x,16));
const hmacKey=key=>crypto.subtle.importKey('raw',hexToBytes(key),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const sign=async(key,value)=>bytesToHex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));
const verify=(key,value,signature)=>/^[a-f0-9]{64}$/.test(signature)&&crypto.subtle.verify('HMAC',key,hexToBytes(signature),enc.encode(value));
function headers(nonce){return new Headers({'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self' 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"})}
function respond(body,status=200,nonce=randomHex()){return new Response(body,{status,headers:headers(nonce)})}
function redirect(path,cookie){const h=headers(randomHex());h.set('Location',path);if(cookie)h.set('Set-Cookie',cookie);return new Response(null,{status:303,headers:h})}
function cookie(value,age){return cookieName+'='+value+'; Path='+base+'; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict'}
function config(env){try{const c=JSON.parse(env.INVOICE_CONFIG);return typeof c.username==='string'&&/^[a-f0-9]{64}$/.test(c.key)&&/^[a-f0-9]{64}$/.test(c.verifier)&&c.issuer?.name&&c.issuer?.abn?c:null}catch{return null}}
function login(error='',status=200){const nonce=randomHex();return respond(loginPage(nonce,error),status,nonce)}
async function validSession(request,key){
 const value=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
 const [expires,nonce,signature,...extra]=value.split('.');
 if(extra.length||!/^\d{10}$/.test(expires)||!(/^[a-f0-9]{48}$/.test(nonce)))return false;
 const time=Number(expires),now=Math.floor(Date.now()/1000);
 return time>now&&time<=now+maxAge&&await verify(key,'session:'+expires+'.'+nonce,signature);
}
export async function invoicePortal(request,env) {
 const url=new URL(request.url),path=url.pathname;
 if(url.protocol!=='https:')return respond('HTTPS is required.',400);
 if(path===base.slice(0,-1)||path===base+'index.html')return redirect(base);
 if(path===base+'hostex/webhook')return invoiceWebhook(request,env);
 const inspectionStatus=path===base+'inspect/status';
 const inspectionSend=path===base+'inspect/send';
 const isHostex=[base+'hostex/bookings',base+'hostex/booking',base+'hostex/status'].includes(path);
 if(!isHostex&&!inspectionStatus&&!inspectionSend&&![base,base+'login',base+'logout',base+'send'].includes(path))return respond('Not found',404);
 const settings=config(env);
 if(!settings)return respond('Invoice generator is not configured. Contact ProHouse administration.',503);
 const key=await hmacKey(settings.key);
 if(inspectionStatus){
  if(request.method!=='GET')return Response.json({error:'Method not allowed.'},{status:405});
  if(request.headers.get('Sec-Fetch-Site')&&!['same-origin','none'].includes(request.headers.get('Sec-Fetch-Site')))return Response.json({error:'Forbidden.'},{status:403});
  const ok=await validSession(request,key);return Response.json({ok},{status:ok?200:401,headers:{'Cache-Control':'no-store, private'}});
 }
 if(isHostex){
  if(request.method!=='GET')return respond('Method not allowed',405);
  if(!await validSession(request,key))return Response.json({error:'Sign in to the invoice portal first.'},{status:401,headers:{'Cache-Control':'no-store'}});
  if(request.headers.get('Sec-Fetch-Site')&&!['same-origin','none'].includes(request.headers.get('Sec-Fetch-Site')))return respond('Forbidden',403);
  return invoiceHostex(request,env);
 }
 if(path!==base){
  if(request.method!=='POST')return respond('Method not allowed',405);
  // Native forms can send an opaque (null) Origin under privacy/referrer policies.
  // Accept it only when browser-controlled Fetch Metadata confirms the same origin.
  const origin=request.headers.get('Origin');
  const site=request.headers.get('Sec-Fetch-Site');
  const sameOrigin=origin===url.origin||((origin===null||origin==='null')&&site==='same-origin');
  if(!sameOrigin||(site&&site!=='same-origin'))return login('For your security, sign in directly from the invoice page.',403);
 }
 if(path===base+'login'){
  if(!env.LONGSTAY_FORM_LIMIT)return respond('Sign-in temporarily unavailable.',503);
  const limit=await env.LONGSTAY_FORM_LIMIT.limit({key:'invoice-login:'+ (request.headers.get('CF-Connecting-IP')||'unknown')});
  if(!limit.success)return login('Too many attempts. Please try again in a minute.',429);
  if(!(request.headers.get('Content-Type')||'').startsWith('application/x-www-form-urlencoded'))return respond('Unsupported form',415);
  const length=Number(request.headers.get('Content-Length')||0);
  if(length>4096)return respond('Request too large',413);
  // Cap the streamed input even if Content-Length is omitted.
  const reader=request.body?.getReader();let size=0;const chunks=[];if(!reader)return login('Enter your username and password.',400);
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return respond('Request too large',413)}chunks.push(value)}
  const data=new Uint8Array(size);let offset=0;for(const part of chunks){data.set(part,offset);offset+=part.length}
  const form=new URLSearchParams(new TextDecoder().decode(data)),user=(form.get('username')||'').trim().toLowerCase(),pass=form.get('password')||'';
  const valid=await verify(key,'login:'+user+'\n'+pass,settings.verifier);
  if(user!==settings.username.toLowerCase()||!valid)return login('Incorrect username or password.',401);
  const expires=Math.floor(Date.now()/1000)+maxAge,token=expires+'.'+randomHex();
  return redirect(base,cookie(token+'.'+await sign(key,'session:'+token),maxAge));
 }
 if(path===base+'logout')return redirect(base,cookie('',0));
 if(inspectionSend){
  if(!await validSession(request,key))return Response.json({error:'Sign in to the ProHouse invoice portal first, then try Send report again.'},{status:401,headers:{'Cache-Control':'no-store, private'}});
  return sendInspection(request,env);
 }
 if(path===base+'send'){
  if(!await validSession(request,key))return new Response(JSON.stringify({error:'Your session has expired. Sign in again before sending.'}),{status:401,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  return sendInvoice(request,env);
 }
 if(request.method!=='GET'&&request.method!=='HEAD')return respond('Method not allowed',405);
 if(!await validSession(request,key))return login();
 const nonce=randomHex();return respond(invoicePage(nonce,settings.issuer),200,nonce);
}



