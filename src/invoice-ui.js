import { calculateAmounts } from './invoice-calculations.js';
import { renderInvoiceImage } from './invoice-image.js';
export const escapeHtml = value => String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const style=`
:root{font:15px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#25251f;background:#f4f4ef;--ink:#22231e;--lime:#e6ff67;--line:#dcded5}
*{box-sizing:border-box}body{margin:0}a{color:inherit}button,input,select{font:inherit}button{cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #809b12;outline-offset:2px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px clamp(18px,4vw,56px);border-bottom:1px solid var(--line);background:white}header img{width:124px;display:block}header nav{display:flex;align-items:center;gap:18px}header a{font-size:13px;font-weight:650;text-decoration:none}.header-title{font-weight:700;color:#55584c;letter-spacing:.045em;font-size:12px}.subtle{color:#686b60;font-size:13px}
h1,h2,p{margin:0}h1{font-size:clamp(30px,4vw,45px);line-height:1.12;letter-spacing:-.045em}h2{font-size:18px;margin-bottom:16px}main{max-width:1350px;margin:auto;padding:36px clamp(14px,4vw,56px) 64px}.top{display:flex;justify-content:space-between;align-items:end;gap:20px;margin-bottom:24px}.top p{margin-top:8px}.layout{display:grid;grid-template-columns:minmax(315px,.92fr) minmax(0,1.2fr);gap:25px;align-items:start}.panel{background:#fff;border:1px solid var(--line);border-radius:18px;padding:24px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:15px}.full{grid-column:1/-1}label{display:block;font-size:12px;font-weight:700;color:#414439}input,select{margin-top:6px;width:100%;padding:11px 12px;background:#fff;color:var(--ink);border:1px solid #c8ccbf;border-radius:8px;min-width:0}fieldset{padding:0;margin:0;border:0}fieldset+fieldset{margin-top:24px;padding-top:24px;border-top:1px solid var(--line)}legend{font-size:18px;font-weight:750;padding:0 0 13px}.help{font-weight:400;color:#6a6d61;font-size:12px;display:block;margin-top:6px}.btn{border:1px solid #24251f;padding:11px 17px;border-radius:8px;background:var(--lime);font-weight:750;color:var(--ink)}.btn.secondary{background:#fff}.btn:disabled{cursor:not-allowed;opacity:.5}.controls{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.checkbox{display:flex;align-items:center;gap:8px}.checkbox input{width:auto;margin:0;accent-color:#526a00}.warning{color:#942b25;background:#fdf0eb;border-radius:8px;padding:12px;margin:12px 0}.warning:empty{display:none}.send-status{border-radius:8px;padding:12px;margin:0 0 18px;background:#f2f6df;color:#344419;font-size:13px;font-weight:600;overflow-wrap:anywhere}.send-status:empty{display:none}.send-status[data-error="true"]{background:#fdf0eb;color:#942b25}.link-button{border:none;background:none;color:#526a00;text-decoration:underline;padding:3px 0;margin-top:4px;font-size:12px}.preview-area{min-width:0}.preview-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}.preview-heading strong{font-size:14px}.paper{background:#fff;box-shadow:0 10px 32px #27271d12;border:1px solid var(--line);padding:clamp(19px,3vw,42px);border-radius:4px;min-width:0}.invoice-top{display:flex;justify-content:space-between;align-items:start;gap:16px;border-bottom:3px solid #33362a;padding-bottom:20px}.invoice-top img{width:130px;max-width:100%;height:auto;margin-bottom:14px}.invoice-title{text-align:right}.invoice-title h2{font-size:clamp(24px,3vw,32px);letter-spacing:-.045em;margin:0 0 8px}.issuer{font-size:11px;line-height:1.5;color:#444}.meta{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:24px 0}.meta small{display:block;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#6c6f60;margin-bottom:4px}.meta strong,.meta span{display:block;overflow-wrap:anywhere}.meta span{font-size:12px;color:#55584d}.invoice-table{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed}.invoice-table th{text-align:left;background:#f0f1e8;font-size:11px;padding:10px;letter-spacing:.035em}.invoice-table td{border-bottom:1px solid var(--line);padding:13px 10px;vertical-align:top;overflow-wrap:anywhere}.invoice-table th:last-child,.invoice-table td:last-child{text-align:right;width:34%;white-space:nowrap;font-variant-numeric:tabular-nums}.invoice-table small{display:block;color:#6a6d61;font-size:11px}.totals{margin-left:auto;width:min(100%,340px);margin-top:16px}.sumline{display:flex;justify-content:space-between;gap:12px;padding:7px 0;font-size:13px}.sumline span:last-child,.sumline strong:last-child{font-variant-numeric:tabular-nums;white-space:nowrap}.grand{background:var(--lime);margin-top:8px;padding:12px;border-radius:4px;font-size:16px;font-weight:850}.reconcile{border-top:1px solid var(--line);margin-top:28px;padding-top:15px}.reconcile h3{font-size:13px;margin:0 0 4px}.reconcile .sumline{font-size:12px}.paper-footer{border-top:1px solid var(--line);padding-top:15px;margin-top:28px;font-size:11px;color:#65685c}.paper [hidden]{display:none}.login-panel{max-width:430px;margin:50px auto;padding:34px}.login-panel img{width:144px}.login-panel h1{margin:24px 0 7px;font-size:33px}.login-panel label{margin-top:17px}.login-panel .btn{width:100%;margin-top:23px}.login-panel .subtle{margin-bottom:20px}.login-links{margin-top:16px;text-align:center;font-size:13px}
@media(max-width:850px){.layout{grid-template-columns:1fr}.top{align-items:start;flex-direction:column}.header-title{display:none}.paper{padding:25px}.panel{padding:20px}}@media(max-width:420px){.fields{grid-template-columns:1fr}.meta{grid-template-columns:1fr}.invoice-top{flex-direction:column}.invoice-title{text-align:left}.invoice-table th:last-child,.invoice-table td:last-child{width:37%}}
@page{size:A4;margin:15mm}
@media print{:root,body{background:#fff;color:#1b1b18;font-size:12pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}header,.top,.editor,.preview-heading,.screen-only{display:none!important}main{margin:0;padding:0;max-width:none}.layout{display:block}.paper{border:0;box-shadow:none;margin:0;padding:0}.invoice-top{flex-direction:row}.invoice-title{text-align:right}.meta{grid-template-columns:1fr 1fr}.invoice-table,.meta,.totals,.reconcile,.invoice-top{break-inside:avoid}.paper-footer{margin-top:30px}.grand{border:1px solid #adb85d}.paper [hidden]{display:none!important}}
`;
const logo='<img src="/assets/prohouse-logo-transparent.png" alt="ProHouse">';
const html=(title,body,nonce,script='')=>`<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} | ProHouse</title><style nonce="${nonce}">${style}</style></head><body>${body}${script?'<script nonce="'+nonce+'">'+script+'</script>':''}</body></html>`;
export function loginPage(nonce,error=''){
 return html('Invoice sign in',`<main><section class="panel login-panel">${logo}<h1>Invoice generator</h1><p class="subtle">Private ProHouse admin access.</p>${error?'<p role="alert" class="warning">'+escapeHtml(error)+'</p>':''}<form method="post" action="/operations/invoice/login"><label>Username or email<input name="username" required autocomplete="username" maxlength="120" autofocus></label><label>Password<input name="password" type="password" required autocomplete="current-password" maxlength="256"></label><button class="btn" type="submit">Sign in</button></form><div class="login-links"><a href="/operations/">Back to operations</a></div></section></main>`,nonce);
}
export function invoicePage(nonce,issuer) {
 const name=escapeHtml(issuer.name),abn=escapeHtml(issuer.abn),address=escapeHtml(issuer.address),email=escapeHtml(issuer.email),phone=escapeHtml(issuer.phone);
 return html('Invoice generator',`
<header><a href="/operations/">${logo}</a><span class="header-title">OPERATIONS / INVOICES</span><nav><a href="/operations/">Operations</a><form method="post" action="/operations/invoice/logout"><button class="btn secondary" type="submit">Sign out</button></form></nav></header>
<main><div class="top"><div><h1>Invoice generator</h1><p class="subtle">Create an accommodation invoice and reconcile booking-channel commission.</p></div><div class="controls"><button class="btn secondary" id="new" type="button">New invoice</button><button class="btn secondary" id="print" type="button">Print / save PDF</button><button class="btn" id="send" type="button">Send invoice</button></div></div>
<p id="send-status" role="status" aria-live="polite" class="send-status screen-only"></p>
<div class="layout"><div class="panel editor"><form id="editor" autocomplete="off">
<fieldset><legend>Invoice details</legend><div class="fields">
<label>Invoice number<input id="number" required maxlength="80"></label><label>Issue date<input type="date" id="issue" required></label>
<label class="full">Guest name<input id="guest" required maxlength="160" placeholder="Full name"></label>
<label class="full">Guest email<input type="email" id="email" required maxlength="180" placeholder="guest@example.com"><span class="help">Invoice email will also CC hi@prohouse.com.au.</span></label>
<label class="full">Bill to<input id="billTo" required maxlength="300"><span class="help">Automatically uses the booking channel and guest name. Edit if needed.</span><button class="link-button" id="billToReset" type="button">Use booking details</button></label>
<label>Check-in<input type="date" id="checkin" required></label><label>Check-out<input type="date" id="checkout" required></label>
<label class="full">Booking channel<input id="channel" list="channels" value="Booking.com" required maxlength="100"><datalist id="channels"><option>Booking.com</option><option>Agoda</option><option>Airbnb</option><option>Expedia</option><option>Direct</option></datalist></label>
<label class="full">Booking reference (optional)<input id="reference" maxlength="100"></label>
</div></fieldset>
<fieldset><legend>Charges</legend><div class="fields">
<label class="full">Accommodation fee (AUD)<input id="amount" type="number" min="0.01" max="1000000" step="0.01" required placeholder="0.00"></label>
<label>Commission (%)<input id="commission" type="number" min="0" max="100" step="0.01" value="15.5" required></label>
<label>GST (%)<input id="gst" type="number" min="0" max="100" step="0.01" value="10" required></label>
<label class="full">GST calculation<select id="basis"><option value="exclusive">Add GST to subtotal</option><option value="inclusive">Entered amount includes GST</option></select></label>
<label class="full">Commission treatment<select id="treatment"><option value="add">Add commission to guest charge</option><option value="deduct">Deduct from proceeds (do not charge guest again)</option></select><span class="help">Commission is calculated on the entered accommodation amount.</span></label>
<label class="full">Document type<select id="doctype"><option value="Invoice">Invoice</option><option value="Tax invoice">Tax invoice (GST-registered supplier)</option></select></label>
<label class="full checkbox"><input id="showCommission" type="checkbox">Include channel commission reconciliation in document</label>
</div></fieldset>
<p id="error" role="alert" class="warning"></p>
<p class="help">Email the PDF invoice to your guest or print and save it. Guest details are not stored by the portal.</p>
</form></div>
<div class="preview-area"><div class="preview-heading"><strong>Live preview</strong><span class="subtle">AUD · A4</span></div>
<article class="paper" id="paper">
<div class="invoice-top"><div>${logo}<div class="issuer"><strong>${name}</strong><br>ABN ${abn}<br>${address}<br>${email}<br>${phone}<br>www.prohouse.com.au</div></div><div class="invoice-title"><h2 id="vTitle">Invoice</h2><div><strong id="vNumber"></strong></div><div class="subtle" id="vIssue"></div></div></div>
<div class="meta"><div><small>Bill to</small><strong id="vBillTo">Booking.com</strong><span id="vEmail"></span></div><div><small>Booking details</small><strong id="vGuest">Guest name</strong><span id="vDates">Check-in – Check-out</span><span id="vNights"></span><span id="vChannel">Booking.com</span><span id="vReference"></span></div></div>
<table class="invoice-table"><thead><tr><th>Description</th><th id="vBasis">Amount (AUD)</th></tr></thead><tbody><tr><td>Accommodation fee<small id="vLineDates"></small></td><td id="vAmount">$0.00</td></tr><tr id="vAdded" hidden><td id="vAddedLabel">Commission payable to Booking.com</td><td id="vAddedAmount">$0.00</td></tr></tbody></table>
<div class="totals"><div class="sumline"><span>Subtotal (excl. GST)</span><strong id="vSubtotal">$0.00</strong></div><div class="sumline"><span id="vGSTLabel">GST (10%)</span><strong id="vGST">$0.00</strong></div><div class="sumline grand"><span>Total (AUD)</span><strong id="vTotal">$0.00</strong></div></div>
<div class="reconcile" id="reconcile"><h3>Channel commission reconciliation</h3><div class="sumline"><span id="vCommissionLabel">Commission payable to Booking.com (15.5%)</span><strong id="vCommission">−$0.00</strong></div><div class="sumline"><strong>ProHouse proceeds after commission</strong><strong id="vNet">$0.00</strong></div><p class="subtle">Proceeds shown before GST remittance or other costs.</p></div>
<footer class="paper-footer">All amounts are in Australian dollars. <span id="taxNotice"></span>For invoice enquiries: ${email}.</footer>
</article></div></div></main>`,nonce,`
const calculateAmounts=${calculateAmounts.toString()};
const renderInvoiceImage=${renderInvoiceImage.toString()};
const issuer=${JSON.stringify(issuer).replace(/</g,'\\u003c')};
const $=id=>document.getElementById(id);
const form=$('editor'), money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').reduce((a,x)=>(a[x.type]=x.value,a),{});
const formatted=v=>v?new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z')):'';
const value=id=>$(id).value.trim(), set=(id,text)=>$(id).textContent=text;
let priorChannel='Booking.com',customBillTo=false,sending=false,lastSent='';
function newInvoice(){form.reset();customBillTo=false;lastSent='';set('send-status','');$('send').disabled=false;const t=today();$('issue').value=t.year+'-'+t.month+'-'+t.day;$('number').value='PH-'+t.year+t.month+t.day+'-'+crypto.randomUUID().slice(0,8).toUpperCase();priorChannel='Booking.com';update()}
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
 $('vAdded').hidden=treatment!=='add';$('reconcile').hidden=!$('showCommission').checked;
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
function invoiceData(){return {number:value('number'),issue:value('issue'),guest:value('guest'),email:value('email'),billTo:value('billTo'),checkin:value('checkin'),checkout:value('checkout'),channel:value('channel'),reference:value('reference'),amount:Number(value('amount')),commission:Number(value('commission')),gst:Number(value('gst')),basis:value('basis'),treatment:value('treatment'),doctype:value('doctype'),showCommission:$('showCommission').checked}}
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
`);
}

