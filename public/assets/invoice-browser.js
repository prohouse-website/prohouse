import { calculateAmounts } from './invoice-calculations.js';
import { renderInvoiceImage } from './invoice-image.js';
const $=id=>document.getElementById(id);
const issuer=JSON.parse($('paper').dataset.issuer);
const form=$('editor'), money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').reduce((a,x)=>(a[x.type]=x.value,a),{});
const formatted=v=>v?new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z')):'';
const value=id=>$(id).value.trim(), set=(id,text)=>$(id).textContent=text;
let priorChannel='Booking.com',customBillTo=false,sending=false,lastSent='',imported=false;
const fixed=()=>value('commissionAmount')===''?null:Number(value('commissionAmount'));
const fees=()=>[fixed(),Number(value('cardFee')),value('cardTreatment')||'deduct'];
function newInvoice(){form.reset();customBillTo=false;lastSent='';imported=false;set('hostexFinancial','');set('hostexStatus','');set('send-status','');$('send').disabled=false;$('new').disabled=false;$('print').disabled=false;const t=today();$('issue').value=t.year+'-'+t.month+'-'+t.day;$('number').value='PH-'+t.year+t.month+t.day+'-'+crypto.randomUUID().slice(0,8).toUpperCase();priorChannel='Booking.com';update()}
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
 const rate=Number(value('commission')),gst=Number(value('gst')),label='Commission payable to '+channel+(fixed()===null?' ('+rate+'%)':'');set('vCommissionLabel',label);set('vAddedLabel',label);set('vGSTLabel','GST ('+gst+'%)');
 $('vAdded').hidden=treatment!=='add';$('vCardAdded').hidden=!(Number(value('cardFee'))>0&&value('cardTreatment')==='add');$('vCardDeduct').hidden=!(Number(value('cardFee'))>0);$('reconcile').hidden=!$('showCommission').checked;$('vPromo').hidden=!$('includePromo').checked;
 set('vBasis',basis==='inclusive'?'Incl. GST (AUD)':'Excl. GST (AUD)');
 try{const result=calculateAmounts(Number(value('amount')),rate,gst,basis,treatment,...fees());
 set('vAmount',money(result.cents));set('vAddedAmount',money(result.commission));set('vSubtotal',money(result.subtotal));set('vGST',money(result.gst));set('vTotal',money(result.total));set('vCommission','−'+money(result.commission));set('vNet',money(result.net));set('vCardAddedAmount',money(result.card||0));set('vCardDeductAmount','−'+money(result.card||0));set('taxNotice',gst>0?'Total includes '+money(result.gst)+' GST. ':'');set('error','');
 }catch{for(const id of ['vAmount','vAddedAmount','vSubtotal','vGST','vTotal','vCommission','vNet'])set(id,'—');set('error','Enter valid charges and percentages.')}
}
form.addEventListener('submit',e=>e.preventDefault());
form.addEventListener('input',e=>{if(e.target.id==='billTo')customBillTo=true;if(e.target.id==='commission')$('commissionAmount').value='';if(e.target.id==='channel'){const next=value('channel');if(next!==priorChannel)$('commissionAmount').value='';if(next.toLowerCase()==='direct')$('commission').value='0';else if(priorChannel.toLowerCase()==='direct')$('commission').value='15.5';priorChannel=next;}update();if(!sending){set('send-status','');$('send').disabled=false}});
$('billToReset').addEventListener('click',()=>{customBillTo=false;update();if(!sending){set('send-status','');$('send').disabled=false}});
$('new').addEventListener('click',()=>{if(confirm('Clear this invoice and start a new one?'))newInvoice()});
$('print').addEventListener('click',()=>{update();if(!form.reportValidity())return;if(imported&&!confirm('Review imported room rates, fees, GST and booking total before issuing this invoice. Continue?'))return;if(value('doctype')==='Tax invoice'&&Number(value('gst'))>0&&!confirm('Confirm ProHouse is registered for GST and the GST amount and treatment are correct.'))return;document.title=value('number')+' - ProHouse';window.print()});
function invoiceData(){return {number:value('number'),issue:value('issue'),guest:value('guest'),email:value('email'),billTo:value('billTo'),checkin:value('checkin'),checkout:value('checkout'),channel:value('channel'),reference:value('reference'),amount:Number(value('amount')),commission:Number(value('commission')),commissionAmount:fixed(),cardFee:Number(value('cardFee')),cardTreatment:value('cardTreatment')||'deduct',gst:Number(value('gst')),basis:value('basis'),treatment:value('treatment'),doctype:value('doctype'),showCommission:$('showCommission').checked,includePromo:$('includePromo').checked}}
function sendStatus(message,error=false){const el=$('send-status');el.dataset.error=String(error);el.textContent=message}
$('send').addEventListener('click',async()=>{
 if(sending)return;update();if(!form.reportValidity())return;
 if(imported&&!confirm('Confirm imported room rates, fees, GST and booking total are correct.'))return;
 const invoice=invoiceData(),fingerprint=JSON.stringify(invoice);
 if(fingerprint===lastSent){sendStatus('This invoice was already accepted for sending.');return}
 if(invoice.doctype==='Tax invoice'&&invoice.gst>0&&!confirm('Confirm ProHouse is registered for GST and the GST amount and treatment are correct.'))return;
 if(!confirm('Send '+invoice.number+' to '+invoice.email+' and BCC hi@prohouse.com.au?'))return;
 sending=true;$('send').disabled=true;$('new').disabled=true;$('print').disabled=true;
 for(const section of form.querySelectorAll('fieldset'))section.disabled=true;
 sendStatus('Preparing and sending your invoice…');
 try{
  const totals=calculateAmounts(invoice.amount,invoice.commission,invoice.gst,invoice.basis,invoice.treatment,invoice.commissionAmount,invoice.cardFee,invoice.cardTreatment);
  const image=await renderInvoiceImage(invoice,issuer,$('paper').querySelector('img'),totals);
  const response=await fetch('/operations/invoice/send',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({invoice,image})});
  let result;try{result=await response.json()}catch{throw Error('The portal could not confirm sending. Check your inbox before retrying.')}
  if(!response.ok||!result.ok)throw Error(result.error||'The email service could not confirm sending.');
  lastSent=fingerprint;sendStatus('Invoice accepted for sending to '+invoice.email+'. BCC: hi@prohouse.com.au.');
 }catch(e){sendStatus(e.message||'Invoice email could not be sent. Please try again.',true)}
 finally{sending=false;$('send').disabled=fingerprint===lastSent;$('new').disabled=false;$('print').disabled=false;for(const section of form.querySelectorAll('fieldset'))section.disabled=false}
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
newInvoice();


// This section only runs in a real browser. Data is loaded from the password-protected Worker.
if(typeof document.createElement==='function'){
 let bookings=[],offset=0,loading=false,lastRevision=null,hasChecked=false,importedBooking=null;
 const status=m=>set('hostexStatus',m);
 const api=async(action,params={})=>{
  const response=await fetch('/operations/invoice/hostex/'+action+'?'+new URLSearchParams(params),{credentials:'same-origin',cache:'no-store'});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Hostex request failed.');
  return result;
 };
 function presetDates(){
  const iso=d=>d.toISOString().slice(0,10),now=Date.now();
  $('hostexStart').value=iso(new Date(now-30*86400000));$('hostexEnd').value=iso(new Date(now+30*86400000));
 }
 function showBookings(){
  const select=$('hostexBooking'),prior=select.value,filter=value('hostexFilter').toLowerCase();
  select.replaceChildren();
  const option=document.createElement('option');option.value='';option.textContent='Select a booking';select.append(option);
  for(const b of bookings.filter(b=>[b.guest,b.reference,b.code,b.channel,b.checkin,b.checkout].join(' ').toLowerCase().includes(filter))){
   const opt=document.createElement('option');opt.value=b.code;opt.textContent=[b.guest||'Unnamed guest',b.channel,b.checkin+' – '+b.checkout,b.reference].filter(Boolean).join(' · ');select.append(opt);
  }
  if(Array.from(select.options).some(o=>o.value===prior))select.value=prior;
  $('hostexImport').disabled=!select.value||loading;
 }
 async function load(more=false){
  if(loading||sending)return;
  loading=true;$('hostexLoad').disabled=true;$('hostexMore').disabled=true;$('hostexImport').disabled=true;
  status('Loading confirmed Hostex bookings…');
  try{
   if(!more){offset=0;bookings=[];showBookings()}
   const result=await api('bookings',{start:value('hostexStart'),end:value('hostexEnd'),reference:value('hostexRef'),offset});
   bookings=[...new Map([...bookings,...result.bookings].map(b=>[b.code,b])).values()];offset+=100;
   $('hostexMore').hidden=!result.hasMore;status(bookings.length?bookings.length+' bookings loaded. Select one to import.':'No confirmed bookings found. Try a different date range or reference.');
  }catch(e){status(e.message)}
  finally{loading=false;$('hostexLoad').disabled=false;$('hostexMore').disabled=false;showBookings()}
 }
 async function importBooking(){
  if(loading||sending||!value('hostexBooking'))return;
  if(value('guest')&&!confirm('Replace the booking details and charges in this invoice with the selected Hostex booking?'))return;
  loading=true;$('hostexLoad').disabled=true;$('hostexMore').disabled=true;$('hostexImport').disabled=true;status('Fetching live reservation and financial transactions…');
  try{
   const result=await api('booking',{code:value('hostexBooking')}),b=result.booking;
   if(!b)throw Error('No booking returned.');
   const fields={guest:b.guest,email:b.email,checkin:b.checkin,checkout:b.checkout,channel:b.channel,reference:b.reference,amount:b.amount??'',commissionAmount:b.commissionAmount??'',cardFee:b.cardFee??'',basis:'inclusive',treatment:'deduct',cardTreatment:'deduct'};
   for(const [id,v] of Object.entries(fields))$(id).value=String(v??'');
   $('commission').value=b.commissionAmount===null?'':String(b.amount>0?Math.min(100,Math.round(b.commissionAmount/b.amount*10000)/100):0);
   $('showCommission').checked=true;customBillTo=false;priorChannel=b.channel;imported=true;
   $('includePromo').checked=false;lastSent='';set('send-status','');$('send').disabled=false;update();
   status('Imported '+b.reference+(b.stayCount>1?' ('+b.stayCount+' stays)':'')+'. Review the figures before sending. Imported rates are treated as GST-inclusive by default; change if needed.');
   const facts=[
    'Hostex accommodation: '+(b.amount===null?'Not available':money(Math.round(b.amount*100))),
    'Hostex gross stay rate (includes commission): '+(b.grossRate===null?'Not available':money(Math.round(b.grossRate*100))),
    'Actual channel commission: '+(b.commissionAmount===null?'Not available':money(Math.round(b.commissionAmount*100))),
    'Recorded card processing expense: '+(b.cardFee===null?'Not available':money(Math.round(b.cardFee*100))),
    'Recorded card-linked reservation income: '+(b.cardPaid===null?'Not available':money(Math.round(b.cardPaid*100)))+' (may be a channel payout, not the guest card charge)',
    'Hostex recorded receipts: '+(b.receivedAmount===null?'Not available':money(Math.round(b.receivedAmount*100)))+' (not necessarily paid by card)',
    ...b.warnings
   ];
   set('hostexFinancial',facts.join('\n'));importedBooking=b;const grossButton=$('hostexGross');grossButton.hidden=b.grossRate===null||b.grossRate===b.amount;grossButton.textContent='Use gross booking rate';
  }catch(e){status(e.message)}
  finally{loading=false;$('hostexLoad').disabled=false;$('hostexMore').disabled=false;showBookings()}
 }
 async function connection(){
  try{
   const state=await api('status');
   set('hostexConnection',!state.configured?'Hostex API token is not configured.':'Hostex API configured · Webhook: '+state.webhook+(state.lastEventAt?' · Last update '+new Date(state.lastEventAt).toLocaleString('en-AU'):''));
   if(hasChecked&&state.revision&&state.revision!==lastRevision){
    if(!loading&&!sending){await load();status('Hostex changed a booking or transaction. Booking list refreshed; re-import to update the invoice. Your edits remain unchanged.')}else status('Hostex changed a booking or transaction. Find bookings and re-import to refresh; your invoice remains unchanged.');
   }
   lastRevision=state.revision;hasChecked=true;
  }catch{set('hostexConnection','Could not check Hostex connection. Sign in again if the session has expired.')}
 }
 $('hostexLoad').addEventListener('click',()=>load());
 $('hostexMore').addEventListener('click',()=>load(true));
 $('hostexFilter').addEventListener('input',showBookings);
 $('hostexBooking').addEventListener('change',()=>{$('hostexImport').disabled=!value('hostexBooking')||loading});
 $('hostexImport').addEventListener('click',importBooking);
 $('hostexGross').addEventListener('click',()=>{
  if(!importedBooking||sending||importedBooking.grossRate===null)return;
  const useGross=$('hostexGross').textContent==='Use gross booking rate';
  $('amount').value=String(useGross?importedBooking.grossRate:importedBooking.amount??'');
  $('hostexGross').textContent=useGross?'Use accommodation-only rate':'Use gross booking rate';
  update();lastSent='';set('send-status','');$('send').disabled=false;
 });
 $('new').addEventListener('click',()=>{if(!$('hostexStart').value){importedBooking=null;$('hostexGross').hidden=true;presetDates();showBookings()}});
 presetDates();connection();load();
 window.setInterval(()=>{if(!document.hidden)connection()},30000);
}
