import {sydneyToday,holidayName,requestDateError} from './guest-shop-dates.js?v=20261227-1';
const $=id=>document.getElementById(id),form=$('checkout-form'),bag=new Map();
let services=[],busy=false;
const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(c/100);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,click,cls,aria)=>{const n=el('button',text,cls);n.type='button';n.onclick=click;if(aria)n.setAttribute('aria-label',aria);return n};
async function api(path,body){const r=await fetch('/api/shop/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to complete request.');return data}
function draw(){const target=$('catalogue');target.replaceChildren();for(const s of services){const c=el('article',undefined,'service-card'),bottom=el('div',undefined,'service-bottom'),qty=bag.get(s.id)||0,controls=el('div',undefined,'quantity');
 c.append(el('span',s.category,'category'),el('h3',s.name),el('p',s.description));const pricing=el('div',undefined,'unit-price');pricing.append(el('strong',money(s.cents),'price'),el('small','per '+(['towel','amenities'].includes(s.id)?'set':'service')));bottom.append(pricing);
 if(qty){controls.append(button('−',()=>change(s.id,-1),'', 'Remove one '+s.name),el('strong',String(qty)),button('+',()=>change(s.id,1),'', 'Add one '+s.name));controls.lastChild.disabled=qty>=10}
 else controls.append(button('Add +',()=>change(s.id,1),'add','Add '+s.name));
 bottom.append(controls);c.append(bottom);target.append(c);
 }if(!services.length)target.append(el('p','No services are available right now.'));
 const cart=$('cart');cart.replaceChildren();let subtotal=0;
 for(const s of services){const qty=bag.get(s.id)||0;if(!qty)continue;subtotal+=s.cents*qty;const row=el('div',undefined,'cart-item');row.append(el('span',qty+' × '+s.name),el('strong',money(s.cents*qty)));cart.append(row)}
 if(!subtotal)cart.append(el('p','Your bag is empty.','muted'));
 const payid=form.elements.method.value==='payid',discount=payid?Math.round(subtotal*.1):0;
 $('subtotal').textContent=money(subtotal);$('discount-row').hidden=!discount;$('discount').textContent='−'+money(discount);$('total').textContent=money(subtotal-discount);
 $('purchase').textContent=payid?'Get PayID payment details':'Continue to secure payment';
 $('purchase').disabled=!subtotal||busy||!form.elements.method.value||!form.elements.refundPolicyAccepted.checked;
}
function change(id,delta){if(busy)return;bag.set(id,Math.max(0,Math.min(10,(bag.get(id)||0)+delta)));draw()}
form.onchange=draw;
const monthFormatter=new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}),dateFormatter=new Intl.DateTimeFormat('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
let calendarMonth=sydneyToday().slice(0,7),blockedDates=new Set();
const calendarError=(value,today=sydneyToday())=>requestDateError(value,today)||(blockedDates.has(value)?'This requested date is unavailable. Choose another date.':'');
const calendarDate=()=>form.elements.date.value;
function moveMonth(delta){const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);renderCalendar()}
function renderCalendar(focusDate=''){
 const today=sydneyToday(),[y,m]=calendarMonth.split('-').map(Number),start=new Date(Date.UTC(y,m-1,1)),count=new Date(Date.UTC(y,m,0)).getUTCDate(),grid=$('calendar-days');
 if(calendarMonth<today.slice(0,7)){calendarMonth=today.slice(0,7);return renderCalendar()}
 if(calendarDate()&&calendarError(calendarDate(),today))form.elements.date.value='';
 $('calendar-month').textContent=monthFormatter.format(start);$('previous-month').disabled=calendarMonth===today.slice(0,7);
 $('selected-request-date').textContent=calendarDate()?dateFormatter.format(new Date(calendarDate()+'T00:00:00Z')):'Choose a date';
 grid.replaceChildren(...['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>el('span',d,'calendar-weekday')));
 for(let i=0;i<(start.getUTCDay()+6)%7;i++)grid.append(el('span','','calendar-blank'));
 for(let d=1;d<=count;d++){const value=new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10),holiday=holidayName(value),label=dateFormatter.format(new Date(value+'T00:00:00Z')),reason=value<=today?'Unavailable':holiday||(blockedDates.has(value)?'Unavailable':'');
 const b=button(String(d),()=>{const msg=calendarError(value,sydneyToday());if(msg){$('notice').textContent=msg;renderCalendar();return}form.elements.date.value=value;$('notice').textContent='';renderCalendar(value);},'calendar-day'+(holiday?' holiday':''),label+(reason?' — '+reason:''));
 b.disabled=!!reason;b.title=holiday||reason||label;b.setAttribute('aria-pressed',String(value===calendarDate()));grid.append(b);if(value===focusDate)b.focus();
 }
}
$('previous-month').onclick=()=>moveMonth(-1);$('next-month').onclick=()=>moveMonth(1);
renderCalendar();window.addEventListener('focus',()=>{renderCalendar();api('catalogue').then(data=>{blockedDates=new Set(data.blockedDates||[]);renderCalendar()}).catch(()=>{})});
const params=new URLSearchParams(location.search);
function showResult(title,lines){const box=$('result');box.replaceChildren(el('h3',title),...lines.map(l=>el('p',l)));box.hidden=false;form.hidden=true;$('cart').hidden=true;}
form.onsubmit=async e=>{e.preventDefault();if(busy)return;renderCalendar();if(!form.reportValidity())return;const dateError=calendarError(calendarDate(),sydneyToday());if(dateError){$('notice').textContent=dateError;$('calendar-days').querySelector('button:not(:disabled)')?.focus();return}busy=true;$('notice').textContent='';draw();try{
 const data=Object.fromEntries(new FormData(form));data.items=[...bag].filter(([,qty])=>qty>0).map(([id,qty])=>({id,qty}));const result=await api('checkout',data);
 if(result.url){location.assign(result.url);return}
 showResult('Awaiting PayID payment', ['Your service is not confirmed until your PayID payment has been received and cleared in our bank account.','Your requested date is subject to availability and is not confirmed by payment.']);
 const details=el('div',undefined,'payid-details');
 const paymentField=(label,value,copyValue,copyLabel,modifier='')=>{const row=el('div',undefined,'payid-detail '+modifier),heading=el('span',label,'payid-detail-label'),content=el('strong',value,'payid-detail-value');row.append(heading,content);if(copyValue!==undefined){const copy=button(copyLabel,async()=>{try{await navigator.clipboard.writeText(copyValue);copy.textContent='Copied';setTimeout(()=>{copy.textContent=copyLabel},1800)}catch{$('notice').textContent='Unable to copy automatically. Please select and copy the text.'}},'secondary');row.append(copy)}return row};
 details.append(paymentField('Amount to transfer',money(result.total),(result.total/100).toFixed(2),'Copy amount','payid-amount'),paymentField('PayID email',result.payid,result.payid,'Copy PayID'),paymentField('Payment reference',result.ref,result.ref,'Copy reference'));
 const backToCart=button('Back to cart / change payment method',()=>{const box=$('result');box.hidden=true;box.replaceChildren();form.hidden=false;$('cart').hidden=false;$('notice').textContent='';draw();form.querySelector('fieldset')?.scrollIntoView({behavior:'smooth',block:'center'});},'secondary');
 $('result').append(details,el('p','Enter the payment reference in your banking app. Please keep it for your records.','small'),el('p','Only return to the cart if you have not transferred the payment. If you have already paid, please do not pay again.','small'),backToCart);
 }catch(e){$('notice').textContent=e.message;if(e.message==='This requested date is unavailable. Choose another date.'){blockedDates.add(calendarDate());renderCalendar()}}finally{busy=false;draw()}
};
async function load(){try{
 const data=await api('catalogue');services=data.services;blockedDates=new Set(data.blockedDates||[]);renderCalendar();
 const stripe=form.querySelector('[value=stripe]'),payid=form.querySelector('[value=payid]');stripe.disabled=!data.stripe;payid.disabled=!data.payid;stripe.checked=data.stripe;payid.checked=!data.stripe&&data.payid;
 if(!data.stripe)stripe.closest('label').querySelector('small').textContent='Currently unavailable';
 draw();
 if(params.has('order')){const check=async()=>{try{const o=await api('status?order='+encodeURIComponent(params.get('order')));showResult(o.status==='paid'?'Payment confirmed':'Checking payment',['Order '+o.ref,'Total '+money(o.total),o.status==='paid'?'Your service request has been received. Your requested date is subject to availability and has not been confirmed. Please keep your order reference.':'Waiting for Stripe to confirm your payment.']);if(o.status!=='paid')setTimeout(check,4000)}catch(e){$('notice').textContent=e.message}};await check()}
 if(params.has('cancelled'))$('notice').textContent='Card checkout was cancelled. You can place a new order.';
 }catch(e){$('catalogue').textContent='We could not load services. Please refresh or contact ProHouse.';$('notice').textContent=e.message}}
load();
