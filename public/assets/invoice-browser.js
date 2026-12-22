import { calculateAmounts } from './invoice-calculations.js';
import { renderInvoiceImage } from './invoice-image.js';
const $=id=>document.getElementById(id);
const issuer=JSON.parse($('paper').dataset.issuer);
const form=$('editor'), money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').reduce((a,x)=>(a[x.type]=x.value,a),{});
const formatted=v=>v?new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z')):'';
const value=id=>$(id).value.trim(), set=(id,text)=>$(id).textContent=text;
let priorChannel='Booking.com',customBillTo=false,sending=false,lastSent='';
function newInvoice(){form.reset();customBillTo=false;lastSent='';set('send-status','');$('send').disabled=false;$('new').disabled=false;$('print').disabled=false;const t=today();$('issue').value=t.year+'-'+t.month+'-'+t.day;$('number').value='PH-'+t.year+t.month+t.day+'-'+crypto.randomUUID().slice(0,8).toUpperCase();priorChannel='Booking.com';update()}
function update(){
 const channel=value('channel')||'Booking.com',guest=value('guest'),start=value('checkin'),end=value('checkout'),basis=value('basis'),treatment=value('treatment');
 if(!customBillTo)$('billTo').value=channel+(guest?' for the stay of '+guest:'');
 $('billTo').setCustomValidity(value('billTo')?'':'Enter the bill-to name.');
 set('vBillTo',value('billTo')||'Bill to');
 $('checkout').min=start||'';
 const nights=start&&end?Math.round((Date.parse(end)-Date.parse(start))/86400000):0;
 $('checkout').setCustomValidity(start&&end&&nights<=0?'Check-out must be after check-in.':'');
 $('guest').setCustomValidity(guest?'':'Enter the guest name.');
 $('channel').setCustomValidity(value('channel')?'':'Enter the booking channel.');
 $('number').setCustomValidity(value('number')?'':'Enter an invoice number.');
 set('vTitle',value('doctype'));set('vNumber',value('number'));set('vIssue',formatted(value('issue')));
 set('vGuest',guest||'Guest name');set('vEmail',value('email'));set('vDates',start&&end?formatted(start)+' – '+formatted(end):'Check-in – Check-out');set('vNights',nights>0?nights+' night'+(nights===1?'':'s'):'');set('vChannel','Booked via '+channel);set('vReference',value('reference')?'Reference: '+value('reference'):'');set('vLineDates',nights>0?nights+' night'+(nights===1?'':'s'):'');
 const rate=Number(value('commission')),gst=Number(value('gst')),label='Commission payable to '+channel+' ('+rate+'%)';set('vCommissionLabel',label);set('vAddedLabel',label);set('vGSTLabel','GST ('+gst+'%)');
 $('vAdded').hidden=treatment!=='add';$('reconcile').hidden=!$('showCommission').checked;$('vPromo').hidden=!$('includePromo').checked;
 set('vBasis',basis==='inclusive'?'Incl. GST (AUD)':'Excl. GST (AUD)');
 try{const result=calculateAmounts(Number(value('amount')),rate,gst,basis,treatment);
 set('vAmount',money(result.cents));set('vAddedAmount',money(result.commission));set('vSubtotal',money(result.subtotal));set('vGST',money(result.gst));set('vTotal',money(result.total));set('vCommission','−'+money(result.commission));set('vNet',money(result.net));set('taxNotice',gst>0?'Total includes '+money(result.gst)+' GST. ':'');set('error','');
 }catch{for(const id of ['vAmount','vAddedAmount','vSubtotal','vGST','vTotal','vCommission','vNet'])set(id,'—');set('error','Enter valid charges and percentages.')}
}
form.addEventListener('submit',e=>e.preventDefault());
form.addEventListener('input',e=>{if(e.target.id==='billTo')customBillTo=true;if(e.target.id==='channel'){const next=value('channel');if(next.toLowerCase()==='direct')$('commission').value='0';else if(priorChannel.toLowerCase()==='direct')$('commission').value='15.5';priorChannel=next;}update();if(!sending){set('send-status','');$('send').disabled=false}});
$('billToReset').addEventListener('click',()=>{customBillTo=false;update();if(!sending){set('send-status','');$('send').disabled=false}});
$('new').addEventListener('click',()=>{if(confirm('Clear this invoice and start a new one?'))newInvoice()});
$('print').addEventListener('click',()=>{update();if(!form.reportValidity())return;if(value('doctype')==='Tax invoice'&&Number(value('gst'))>0&&!confirm('Confirm ProHouse is registered for GST and the GST amount and treatment are correct.'))return;document.title=value('number')+' - ProHouse';window.print()});
function invoiceData(){return {number:value('number'),issue:value('issue'),guest:value('guest'),email:value('email'),billTo:value('billTo'),checkin:value('checkin'),checkout:value('checkout'),channel:value('channel'),reference:value('reference'),amount:Number(value('amount')),commission:Number(value('commission')),gst:Number(value('gst')),basis:value('basis'),treatment:value('treatment'),doctype:value('doctype'),showCommission:$('showCommission').checked,includePromo:$('includePromo').checked}}
function sendStatus(message,error=false){const el=$('send-status');el.dataset.error=String(error);el.textContent=message}
$('send').addEventListener('click',async()=>{
 if(sending)return;update();if(!form.reportValidity())return;
 const invoice=invoiceData(),fingerprint=JSON.stringify(invoice);
 if(fingerprint===lastSent){sendStatus('This invoice was already accepted for sending.');return}
 if(invoice.doctype==='Tax invoice'&&invoice.gst>0&&!confirm('Confirm ProHouse is registered for GST and the GST amount and treatment are correct.'))return;
 if(!confirm('Send '+invoice.number+' to '+invoice.email+' and CC hi@prohouse.com.au?'))return;
 sending=true;$('send').disabled=true;$('new').disabled=true;$('print').disabled=true;
 for(const section of form.querySelectorAll('fieldset'))section.disabled=true;
 sendStatus('Preparing and sending your invoice…');
 try{
  const totals=calculateAmounts(invoice.amount,invoice.commission,invoice.gst,invoice.basis,invoice.treatment);
  const image=await renderInvoiceImage(invoice,issuer,$('paper').querySelector('img'),totals);
  const response=await fetch('/operations/invoice/send',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({invoice,image})});
  let result;try{result=await response.json()}catch{throw Error('The portal could not confirm sending. Check your inbox before retrying.')}
  if(!response.ok||!result.ok)throw Error(result.error||'The email service could not confirm sending.');
  lastSent=fingerprint;sendStatus('Invoice accepted for sending to '+invoice.email+'. CC: hi@prohouse.com.au.');
 }catch(e){sendStatus(e.message||'Invoice email could not be sent. Please try again.',true)}
 finally{sending=false;$('send').disabled=fingerprint===lastSent;$('new').disabled=false;$('print').disabled=false;for(const section of form.querySelectorAll('fieldset'))section.disabled=false}
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
newInvoice();

