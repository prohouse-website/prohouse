const $=id=>document.getElementById(id),form=$('checkout-form'),bag=new Map();
let services=[],busy=false;
const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(c/100);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,click,cls,aria)=>{const n=el('button',text,cls);n.type='button';n.onclick=click;if(aria)n.setAttribute('aria-label',aria);return n};
async function api(path,body){const r=await fetch('/api/shop/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to complete request.');return data}
function draw(){const target=$('catalogue');target.replaceChildren();const groups=new Map();for(const s of services){const category=s.category||'Other services';if(!groups.has(category)){const section=el('section',undefined,'shop-category'),heading=el('h3',category,'shop-category-title'),grid=el('div',undefined,'service-grid');section.append(heading,grid);target.append(section);groups.set(category,grid)}const grid=groups.get(category);const c=el('article',undefined,'service-card'),bottom=el('div',undefined,'service-bottom'),qty=bag.get(s.id)||0,controls=el('div',undefined,'quantity');
 c.append(el('h4',s.name),el('p',s.description));const pricing=el('div',undefined,'unit-price');pricing.append(el('strong',money(s.cents),'price'),el('small','per '+(['towel','amenities'].includes(s.id)?'set':'service')));bottom.append(pricing);
 if(qty){controls.append(button('−',()=>change(s.id,-1),'', 'Remove one '+s.name),el('strong',String(qty)),button('+',()=>change(s.id,1),'', 'Add one '+s.name));controls.lastChild.disabled=qty>=10}
 else controls.append(button('Add +',()=>change(s.id,1),'add','Add '+s.name));
 bottom.append(controls);c.append(bottom);grid.append(c);
 }if(!services.length)target.append(el('p','No services are available right now.'));
 const cart=$('cart');cart.replaceChildren();let subtotal=0,payidDiscount=0;
 for(const s of services){const qty=bag.get(s.id)||0;if(!qty)continue;subtotal+=s.cents*qty;payidDiscount+=Math.min(300,Math.max(0,s.cents-1))*qty;const row=el('div',undefined,'cart-item');row.append(el('span',qty+' × '+s.name),el('strong',money(s.cents*qty)));cart.append(row)}
 if(!subtotal)cart.append(el('p','Your bag is empty.','muted'));
 const payid=form.elements.method.value==='payid',discount=payid?payidDiscount:0;
 $('subtotal').textContent=money(subtotal);$('discount-row').hidden=!discount;$('discount').textContent='−'+money(discount);$('total').textContent=money(subtotal-discount);
 $('purchase').textContent=payid?'Get PayID payment details':'Continue to secure payment';
 $('purchase').disabled=!subtotal||busy||!form.elements.method.value||!form.elements.refundPolicyAccepted.checked;
}
function change(id,delta){if(busy)return;bag.set(id,Math.max(0,Math.min(10,(bag.get(id)||0)+delta)));draw()}
form.onchange=draw;
const params=new URLSearchParams(location.search);
function showResult(title,lines){const box=$('result');box.replaceChildren(el('h3',title),...lines.map(l=>el('p',l)));box.hidden=false;form.hidden=true;$('cart').hidden=true;}
let activeOrder='',statusTimer,checking=false,paidDisplayed=false;
function rememberOrder(id){
 activeOrder=id;paidDisplayed=false;clearTimeout(statusTimer);
 history.replaceState(null,'',location.pathname+'?order='+encodeURIComponent(id));
}
function showPaid(o,id){
 paidDisplayed=true;clearTimeout(statusTimer);$('notice').textContent='';
 showResult('Payment confirmed',['Order '+o.ref,'Total '+money(o.total),'Your service request has been received. Service timing is subject to availability.']);
 const receipt=el('section',undefined,'receipt-actions'),heading=el('h3','Your receipt'),pdf=el('a','Download receipt (PDF)','secondary receipt-download');
 pdf.href='/api/shop/receipt/pdf?order='+encodeURIComponent(id);pdf.download='ProHouse-Receipt-'+o.ref+'.pdf';
 const emailForm=el('form',undefined,'receipt-email-form'),label=el('label','Email address','field'),input=el('input'),send=el('button','Email receipt','primary'),message=el('p','','small');
 input.type='email';input.required=true;input.maxLength=254;input.autocomplete='email';input.placeholder='you@example.com';label.append(input);send.type='submit';message.setAttribute('role','status');emailForm.append(label,send,message);
 emailForm.onsubmit=async e=>{e.preventDefault();if(!emailForm.reportValidity()||send.disabled)return;send.disabled=true;message.textContent='Sending…';try{const r=await api('receipt/email',{order:id,email:input.value.trim()});message.textContent=r.sent?'Receipt sent to '+input.value.trim()+'.':'Receipt queued for email. You can also download the PDF.'}catch(e){message.textContent=e.message}finally{send.disabled=false}};
 receipt.append(heading,pdf,emailForm);$('result').append(receipt);
}
function showPayid(result){
 showResult('Awaiting PayID payment', ['Your service is not confirmed until your PayID payment has been received and cleared in our bank account.','Service timing is subject to availability.']);
 const details=el('div',undefined,'payid-details');
 const paymentField=(label,value,copyValue,copyLabel,modifier='')=>{const row=el('div',undefined,'payid-detail '+modifier),heading=el('span',label,'payid-detail-label'),content=el('strong',value,'payid-detail-value');row.append(heading,content);if(copyValue!==undefined){const copy=button(copyLabel,async()=>{try{await navigator.clipboard.writeText(copyValue);copy.textContent='Copied';setTimeout(()=>{copy.textContent=copyLabel},1800)}catch{$('notice').textContent='Unable to copy automatically. Please select and copy the text.'}},'secondary');row.append(copy)}return row};
 details.append(paymentField('Amount to transfer',money(result.total),(result.total/100).toFixed(2),'Copy amount','payid-amount'),paymentField('PayID email',result.payid,result.payid,'Copy PayID'),paymentField('Payment reference',result.ref,result.ref,'Copy reference'));
 const backToCart=button('Back to cart / change payment method',()=>{activeOrder='';clearTimeout(statusTimer);history.replaceState(null,'',location.pathname);const box=$('result');box.hidden=true;box.replaceChildren();form.hidden=false;$('cart').hidden=false;$('notice').textContent='';draw();form.querySelector('fieldset')?.scrollIntoView({behavior:'smooth',block:'center'});},'secondary');
 $('result').append(details,el('p','Enter the payment reference in your banking app. Please keep it for your records.','small'),el('p','Only return to the cart if you have not transferred the payment. If you have already paid, please do not pay again.','small'),button('Check payment status',()=>checkStatus(result.id),'primary'),el('p','Keep this page or bookmark it to download or email your receipt after your payment clears.','small'),backToCart);

}
async function checkStatus(id,retries=0){
 if(activeOrder!==id||checking||paidDisplayed)return;
 checking=true;clearTimeout(statusTimer);$('notice').textContent='';
 try{
  const o=await api('status?order='+encodeURIComponent(id));
  if(activeOrder!==id)return;
  if(o.status==='paid'){showPaid(o,id);return}
  if(o.method==='payid'){showPayid({...o,id,payid:'hi@prohouse.com.au'});return}
  showResult('Checking payment',['Order '+o.ref,'Total '+money(o.total),'Waiting for Stripe to confirm your payment.']);
  $('result').append(button('Check payment status',()=>checkStatus(id),'secondary'));
  if(retries<15)statusTimer=setTimeout(()=>checkStatus(id,retries+1),4000);
 }catch(e){$('notice').textContent=e.message}finally{checking=false}
}
window.addEventListener('focus',()=>{if(activeOrder&&!paidDisplayed)checkStatus(activeOrder)});

form.onsubmit=async e=>{e.preventDefault();if(busy)return;if(!form.reportValidity())return;busy=true;$('notice').textContent='';draw();try{
 const data=Object.fromEntries(new FormData(form));data.items=[...bag].filter(([,qty])=>qty>0).map(([id,qty])=>({id,qty}));const result=await api('checkout',data);
 if(result.url){location.assign(result.url);return}
 rememberOrder(result.id);showPayid(result);
 }catch(e){$('notice').textContent=e.message;}finally{busy=false;draw()}
};
async function load(){try{
 const data=await api('catalogue');services=data.services;
 const stripe=form.querySelector('[value=stripe]'),payid=form.querySelector('[value=payid]');stripe.disabled=!data.stripe;payid.disabled=!data.payid;stripe.checked=data.stripe;payid.checked=!data.stripe&&data.payid;
 if(!data.stripe)stripe.closest('label').querySelector('small').textContent='Currently unavailable';
 draw();
 if(params.has('order')){activeOrder=params.get('order');await checkStatus(activeOrder)}
 if(params.has('cancelled'))$('notice').textContent='Card checkout was cancelled. You can place a new order.';
 }catch(e){$('catalogue').textContent='We could not load services. Please refresh or contact ProHouse.';$('notice').textContent=e.message}}
load();
