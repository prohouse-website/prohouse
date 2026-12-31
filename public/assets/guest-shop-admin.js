const $=id=>document.getElementById(id),key='prohouseRentalOwner',owner='/api/rental-v2/owner/',shop='/api/shop/admin/';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(c/100);
const button=(text,fn)=>{const b=el('button',text,'secondary');b.type='button';b.onclick=fn;return b};
let busy=false,view='orders',catalogue=[];
async function api(path,body){const token=sessionStorage.getItem(key);const headers={};if(token)headers.Authorization='Bearer '+token;if(body)headers['Content-Type']='application/json';const r=await fetch(path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json().catch(()=>({}));if(r.status===403&&path.startsWith(shop)){sessionStorage.removeItem(key);setSigned(false)}if(!r.ok)throw Error(data.error||data.message||'Request failed.');return data}
async function run(fn){if(busy)return;busy=true;$('desk').inert=true;$('signin').inert=true;$('notice').textContent='';try{await fn()}catch(e){$('notice').textContent=e.message}finally{busy=false;$('desk').inert=false;$('signin').inert=false}}
function setSigned(v){$('signin').hidden=v;$('desk').hidden=!v;$('signout').hidden=!v;if(!v){$('order-list').replaceChildren();$('service-list').replaceChildren();edit()}}
function edit(s){const f=$('service-form');f.reset();f.elements.id.value=s?.id||'';f.elements.name.value=s?.name||'';f.elements.description.value=s?.description||'';f.elements.category.value=s?.category||'';f.elements.price.value=s?(s.cents/100).toFixed(2):'';f.elements.active.checked=s?!!s.active:true;$('editor-title').textContent=s?'Edit service':'Add service'}
async function loadServices(){const data=await api(shop+'catalogue');catalogue=data.services;const list=$('service-list');list.replaceChildren();for(const s of catalogue){const card=el('article',undefined,'admin-card'),row=el('div',undefined,'row');row.append(el('h3',s.name),el('span',s.active?'Visible':'Hidden','state'));card.append(row,el('p',s.description),el('strong',money(s.cents)+' · '+s.category),el('div'));card.lastChild.append(button('Edit',()=>edit(s)),button(s.active?'Hide':'Restore',()=>run(async()=>{await api(shop+'services',{...s,active:!s.active});await loadServices();edit()})));list.append(card)}}
async function loadOrders(){const {orders}=await api(shop+'orders');const list=$('order-list');list.replaceChildren();if(!orders.length){list.append(el('p','No orders yet.','muted'));return}
 for(const o of orders){const card=el('article',undefined,'admin-card'),row=el('div',undefined,'row'),labels={paid:'Paid',awaiting_payment:'Awaiting PayID',stripe_pending:'Card checkout pending'};
 row.append(el('h3',o.ref+' · '+money(o.total)),el('span',labels[o.status]||o.status,'state '+o.status));card.append(row,el('p',o.guest+' · Room '+o.room+(o.email?' · '+o.email:'')),el('p',(o.requested_date?'Requested '+o.requested_date+' · ':'')+(o.method==='stripe'?'Card':'PayID')),el('p',JSON.parse(o.items).map(i=>i.qty+' × '+i.name+' · '+money(i.qty*i.cents)).join('\n'),'order-summary'));
 if(o.booking)card.append(el('p','Booking: '+o.booking));if(o.notes)card.append(el('p','Notes: '+o.notes));
 if(o.status==='awaiting_payment'&&o.method==='payid')card.append(button('Verify funds received',()=>{if(confirm('Confirm that '+money(o.total)+' has arrived for '+o.ref+'?'))run(async()=>{await api(shop+'verify',{id:o.id});await loadOrders()})}));
 list.append(card);
 }}
async function refresh(){if(view==='services')await loadServices();else await loadOrders()}
async function start(){await api(owner+'me');setSigned(true);await refresh()}
$('login').onsubmit=e=>{e.preventDefault();run(async()=>{const data=await api(owner+'password/login',Object.fromEntries(new FormData(e.target)));sessionStorage.setItem(key,data.session);e.target.elements.password.value='';await start()})};
$('signout').onclick=()=>run(async()=>{try{await api(owner+'logout',{})}finally{sessionStorage.removeItem(key);setSigned(false)}});
$('refresh').onclick=()=>run(refresh);
for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>run(async()=>{view=b.dataset.view;for(const t of document.querySelectorAll('[data-view]'))t.setAttribute('aria-current',String(t===b));$('orders').hidden=view!=='orders';$('services').hidden=view!=='services';await refresh()});
$('new-service').onclick=()=>edit();
$('service-form').onsubmit=e=>{e.preventDefault();run(async()=>{const f=e.target.elements;await api(shop+'services',{id:f.id.value,name:f.name.value,description:f.description.value,category:f.category.value,cents:Math.round(Number(f.price.value)*100),active:f.active.checked});edit();await loadServices();$('notice').textContent='Service saved.'})};
if(sessionStorage.getItem(key))run(async()=>{try{await start()}catch(e){sessionStorage.removeItem(key);setSigned(false);throw e}});
