import { PDFDocument } from 'pdf-lib';
import { calculateAmounts } from './invoice-calculations.js';
import { DIRECT_SLOGAN, DIRECT_BOOKING_URL } from '../public/assets/invoice-brand.js';

const MAX_BODY=3*1024*1024;
const IMAGE_WIDTH=1785, IMAGE_HEIGHT=2526;
const office='hi@prohouse.com.au';
function json(status,body){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}})}
function cleanText(x,limit,required=true){
 if(typeof x!=='string'||x.length>limit||/[\u0000-\u001f\u007f]/.test(x)||required&&!x.trim())throw Error('Complete all required invoice details.');
 return x.trim();
}
function date(x){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))throw Error('Enter valid dates.');
 const d=new Date(x+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==x)throw Error('Enter valid dates.');return x;
}
function rate(x,max,min=0){if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max||Math.abs(x*100-Math.round(x*100))>1e-6)throw Error('Enter valid charges and percentages.');return x;}
export function validateInvoice(data){
 if(!data||typeof data!=='object')throw Error('Missing invoice details.');
 const invoice={
  number:cleanText(data.number,80),issue:date(data.issue),guest:cleanText(data.guest,160),email:cleanText(data.email,180),billTo:cleanText(data.billTo,300),
  checkin:date(data.checkin),checkout:date(data.checkout),channel:cleanText(data.channel,100),reference:cleanText(data.reference??'',100,false),
  amount:rate(data.amount,1000000,.01),commission:rate(data.commission,100),gst:rate(data.gst,100),
  commissionAmount:data.commissionAmount==null?null:rate(data.commissionAmount,1000000),cardFee:rate(data.cardFee??0,1000000),cardTreatment:data.cardTreatment??'deduct',
  basis:data.basis,treatment:data.treatment,doctype:data.doctype,showCommission:data.showCommission===true,includePromo:data.includePromo===true
 };
 // A single address only, not a recipient list or display-name header.
 if(!/^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+\.[^\s<>,;@"\\]+$/.test(invoice.email))throw Error('Enter one valid guest email address.');
 if(invoice.checkout<=invoice.checkin)throw Error('Check-out must be after check-in.');
 if(!['Invoice','Tax invoice'].includes(invoice.doctype))throw Error('Invalid document type.');
 calculateAmounts(invoice.amount,invoice.commission,invoice.gst,invoice.basis,invoice.treatment,invoice.commissionAmount,invoice.cardFee,invoice.cardTreatment);
 return invoice;
}
async function readJson(request){
 const length=Number(request.headers.get('Content-Length')||0);
 if(length>MAX_BODY)throw Error('The invoice image is too large.');
 if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))throw Error('Unsupported invoice request.');
 const reader=request.body?.getReader();if(!reader)throw Error('Missing invoice details.');
 let size=0;const chunks=[];
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
  if(size>MAX_BODY){await reader.cancel();throw Error('The invoice image is too large.')}chunks.push(value)}
 const bytes=new Uint8Array(size);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length}
 try{return JSON.parse(new TextDecoder().decode(bytes))}catch{throw Error('Invalid invoice data.')}
}
function pngBytes(image){
 if(typeof image!=='string'||image.length>MAX_BODY||!image.startsWith('data:image/png;base64,'))throw Error('The invoice attachment could not be prepared.');
 let raw;try{raw=atob(image.slice(22))}catch{throw Error('Invalid invoice attachment.')}
 const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
 if(bytes.length<33||![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((v,i)=>bytes[i]===v))throw Error('Invalid invoice image.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(16)!==IMAGE_WIDTH||view.getUint32(20)!==IMAGE_HEIGHT)throw Error('Unexpected invoice page dimensions.');
 return bytes;
}
export async function invoiceAttachment(invoice,image){
 const bytes=pngBytes(image),pdf=await PDFDocument.create();
 const png=await pdf.embedPng(bytes),page=pdf.addPage([595,842]);
 page.drawImage(png,{x:0,y:0,width:595,height:842});
 pdf.setTitle(invoice.number+' - ProHouse '+invoice.doctype);
 pdf.setAuthor('ProHouse Australia');pdf.setSubject('Accommodation invoice');
 const issued=new Date(invoice.issue+'T00:00:00Z');pdf.setCreationDate(issued);pdf.setModificationDate(issued);
 const content=await pdf.saveAsBase64();
 return {filename:(invoice.number.replace(/[^a-zA-Z0-9._-]/g,'-').replace(/^[.]+/,'').slice(0,80)||'ProHouse-invoice')+'.pdf',content};
}
const digestHex=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const formatDate=value=>new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));
/** Called only after the invoice portal has checked the method, origin and signed session. */
export async function sendInvoice(request,env,sendFetch=fetch){
 if(!env.RESEND_API_KEY||!env.LONGSTAY_FORM_LIMIT)return json(503,{error:'Invoice email is temporarily unavailable. Please save the PDF instead.'});
 const limit=await env.LONGSTAY_FORM_LIMIT.limit({key:'invoice-email:'+ (request.headers.get('CF-Connecting-IP')||'unknown')});
 if(!limit.success)return json(429,{error:'Too many send attempts. Please wait a minute before retrying.'});
 let invoice,attachment;
 try{
  const data=await readJson(request);invoice=validateInvoice(data.invoice);
  attachment=await invoiceAttachment(invoice,data.image);
 }catch(error){return json(400,{error:error?.message?.startsWith('Invalid')||error?.message?.startsWith('Enter')||error?.message?.startsWith('Complete')||error?.message?.startsWith('Check-out')||error?.message?.startsWith('The invoice')||error?.message?.startsWith('Unexpected invoice')?error.message:'The invoice PDF could not be prepared. Check the form and try again.'})}
 const totals=calculateAmounts(invoice.amount,invoice.commission,invoice.gst,invoice.basis,invoice.treatment,invoice.commissionAmount,invoice.cardFee,invoice.cardTreatment);
 const money=new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(totals.total/100);
 const key='prohouse-invoice/'+await digestHex(JSON.stringify(invoice));
 const promo=invoice.includePromo?'\n\n'+DIRECT_SLOGAN+'\nBook your next stay: '+DIRECT_BOOKING_URL+'\n\nTo stop receiving marketing offers, reply to this email with unsubscribe in the subject line.':'';
 const payload={
  from:'ProHouse Australia <no-reply@prohouse.com.au>',
  to:[invoice.email],
  bcc:[office],
  reply_to:office,
  subject:'ProHouse '+invoice.doctype.toLowerCase()+' '+invoice.number,
  text:'Hi '+invoice.guest+',\n\nPlease find attached your '+invoice.doctype.toLowerCase()+' for your stay with ProHouse from '+formatDate(invoice.checkin)+' to '+formatDate(invoice.checkout)+'.\n\nInvoice number: '+invoice.number+'\nTotal: '+money+' AUD\n\nThank you for staying with us. If you have any questions, please reply to this email.'+promo+'\n\nKind regards,\nProHouse Australia\nwww.prohouse.com.au',
  attachments:[attachment]
 };
 try{
  const res=await sendFetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  if(!res.ok)return json(res.status===409?409:502,{error:res.status===409?'An invoice with these details may already have been sent. Check the ProHouse inbox before retrying.':'The email service could not accept your invoice. Please try again shortly.'});
  const result=await res.json();if(typeof result.id!=='string'||!result.id)return json(502,{error:'The email service did not confirm acceptance. Check your inbox before retrying.'});
  return json(200,{ok:true});
 }catch{return json(502,{error:'The email service did not confirm acceptance. Check your inbox before retrying.'})}
}

