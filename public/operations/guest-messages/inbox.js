const el = id => document.getElementById(id);
const sessionKey = 'prohouseRentalOwner';
const api = '/api/guest-messages/';
let selected = null, revision = '', offset = 0, busy = false;
async function call(path, body) {
  const headers = {Authorization:'Bearer '+(sessionStorage.getItem(sessionKey)||'')};
  const options = {headers,cache:'no-store'};
  if(body) Object.assign(options,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const response = await fetch(path,options);
  const result = await response.json();
  if (response.status === 403 && path.startsWith(api)) {
    el('signin').hidden=false; el('desk').hidden=true;
  }
  if (!response.ok) throw Error(result.error || result.message || 'Request failed.');
  return result;
}
async function run(fn) {
  if(busy) return;
  busy=true; el('desk').inert=true; el('signin').inert=true; el('notice').textContent='';
  try { await fn(); } catch(e) { el('notice').textContent=e.message; }
  finally { busy=false; el('desk').inert=false; el('signin').inert=false; }
}
function clearSelection() {
  selected=null; revision=''; el('title').textContent='Paste a guest message';
  el('history').textContent=''; el('promptLabel').hidden=false; el('send').hidden=true; el('learnThread').hidden=true;
  el('reply').value=''; el('prompt').value='';
  document.querySelector('#threads .active')?.classList.remove('active');
}
function canDiscard() {
  return !(el('reply').value.trim() || el('prompt').value.trim()) || confirm('Discard the current text?');
}
async function selectThread(thread,button) {
  if(!canDiscard()) return;
  const data=await call(api+'thread?id='+encodeURIComponent(thread.id));
  clearSelection(); selected=thread; revision=data.revision;
  button.classList.add('active'); el('title').textContent=thread.guest;
  el('promptLabel').hidden=true; el('send').hidden=false; el('learnThread').hidden=false; el('reply').value=data.draft||'';
  const booking=data.stay ? 'Hostex booking · Check-in '+data.stay.arrival+' · Checkout '+data.stay.departure+(data.stay.security?' · Security deposit '+data.stay.security:'') : 'Booking details require verification.';
  el('history').textContent=booking+'\n\n'+data.messages.map(m=>[m.sender,m.at,m.text].filter(Boolean).join(' · ')).join('\n\n');
}
async function inbox(reset) {
  const start=reset?0:offset;
  const {threads}=await call(api+'inbox?offset='+start);
  if(reset) el('threads').replaceChildren();
  for(const thread of threads) {
    const button=document.createElement('button');
    button.textContent=[thread.guest,thread.property,thread.channel].filter(Boolean).join(' · ');
    if(selected?.id===thread.id) button.classList.add('active');
    button.onclick=()=>run(()=>selectThread(thread,button)); el('threads').append(button);
  }
  offset=start+threads.length; el('more').hidden=threads.length<20;
  if(!offset) el('connection').textContent='No conversations yet.';
}
async function automation(result) {
  const state=result || await call(api+'automation');
  el('modeInfo').textContent=state.mode==='auto'?'Automatic routine replies · exceptions require review':'Supervised mode · drafts only, nothing sent automatically';
  el('setMode').textContent=state.mode==='auto'?'Switch to supervised':'Enable routine auto-replies';
  el('setMode').onclick=()=>run(async()=>{const mode=state.mode==='auto'?'draft':'auto';if(mode==='auto'&&!confirm('Enable future automatic routine replies for Wolli Creek guests? Refunds, access issues, changes and exceptions still require your review.'))return; await automation(await call(api+'mode',{mode}));});
  el('kbStatus').textContent=state.knowledgeCount+' Hostex FAQs synced'+(state.knowledgeAt?' · '+new Date(state.knowledgeAt).toLocaleString():'')+' · Webhook: '+state.webhook;
  el('autoStatus').textContent='Inbox monitoring '+(state.enabled?'on':'off')+' · '+state.health+(state.checked?' · '+new Date(state.checked).toLocaleTimeString():'');
  el('toggleAuto').textContent=state.enabled?'Pause monitoring':'Resume monitoring';
  el('toggleAuto').onclick=()=>run(async()=>automation(await call(api+'switch',{enabled:!state.enabled})));
  el('queue').replaceChildren();
  if(!state.review.length) el('queue').textContent='No messages waiting.';
  for(const item of state.review){
    const row=document.createElement('p'), open=document.createElement('button'), resolve=document.createElement('button');
    open.textContent='Open conversation';resolve.textContent='Mark reviewed';resolve.className='secondary';
    open.onclick=()=>run(()=>selectThread({id:item.thread,guest:'Hostex conversation '+item.thread,channel:'Hostex'},open));
    resolve.onclick=()=>run(async()=>automation(await call(api+'resolve',{thread:item.thread,message:item.message})));
    const teach=document.createElement('button');teach.textContent='Teach from this';teach.className='secondary';
    teach.onclick=()=>run(async()=>{
      const data=await call(api+'thread?id='+encodeURIComponent(item.thread));
      const message=data.messages.find(m=>String(m.id)===String(item.message) && m.sender==='guest');
      editFaq(null,message?.text||'');el('teach').open=true;el('faqQuestion').focus();
    });
    row.append(item.reason+' ',open,' ',teach,' ',resolve);el('queue').append(row);
  }
}
async function start() {
  const status=await call(api+'status');
  el('signin').hidden=true; el('desk').hidden=false;
  el('connection').textContent=status.connected?'Hostex connected':'Awaiting Hostex token. You can draft from pasted messages.';
  el('refresh').disabled=!status.connected;
  await automation();
  if(el('teach').open) showFaqs((await call(api+'knowledge')).entries);
  if(status.connected) await inbox(true);
}
el('login').onsubmit=e=>{e.preventDefault();run(async()=>{
  const r=await call('/api/rental-v2/owner/password/login',{email:el('email').value,password:el('password').value});
  sessionStorage.setItem(sessionKey,r.session);el('password').value='';await start();
});};
el('manual').onclick=()=>{if(canDiscard()) clearSelection();};
el('refresh').onclick=()=>run(async()=>{await automation();await inbox(true);});
el('more').onclick=()=>run(()=>inbox(false));
el('generate').onclick=()=>run(async()=>{
  const conversation=selected?[selected.property,el('history').textContent].join('\n').slice(-16000):el('prompt').value.trim();
  if(!conversation.trim()) throw Error('Enter a guest message first.');
  const result=await call(api+'draft'+(selected?'?id='+encodeURIComponent(selected.id):''),{conversation});
  el('reply').value=result.reply;
});
el('copy').onclick=()=>run(async()=>{
  if(!el('reply').value.trim()) throw Error('Write or draft a reply first.');
  await navigator.clipboard.writeText(el('reply').value); el('notice').textContent='Reply copied.';
});
el('send').onclick=()=>run(async()=>{
  const message=el('reply').value.trim();
  if(!selected || !message) throw Error('Write a reply first.');
  if(!confirm('Send this reply to '+selected.guest+' through '+selected.channel+'?')) return;
  await call(api+'send?id='+encodeURIComponent(selected.id),{message,revision});
  clearSelection(); el('notice').textContent='Reply submitted to Hostex.'; await inbox(true);
});
if(sessionStorage.getItem(sessionKey)) run(start); else el('signin').hidden=false;

if(location.hash==='#test') el('tester').open=true;
function showHostexKb(entries){
  const list=el('hostexKbList');list.replaceChildren();
  if(!entries.length)list.textContent='No synced FAQs yet.';
  for(const e of entries){const item=document.createElement('details'),q=document.createElement('summary'),a=document.createElement('p');q.textContent=e.question;a.textContent=e.answer;item.append(q,a);list.append(item);}
}
el('hostexKb').ontoggle=()=>{if(el('hostexKb').open&&!el('desk').hidden)run(async()=>showHostexKb((await call(api+'hostex-knowledge')).entries));};
el('syncKb').onclick=()=>run(async()=>{const data=await call(api+'sync-knowledge',{});showHostexKb(data.entries);el('hostexKb').open=true;await automation();el('notice').textContent=data.count+' Hostex FAQs synced.';});
el('learnThread').onclick=()=>run(async()=>{
  if(!selected)return;
  const data=await call(api+'suggest-faq?id='+encodeURIComponent(selected.id),{});
  editFaq(null,data.question);el('faqAnswer').value=data.answer;el('teach').open=true;
  el('notice').textContent='Review this proposed FAQ and remove private details before saving.';
});
el('trySample').onclick=()=>run(async()=>{
  el('sampleResult').textContent='Testing…';
  try {
    const result=await call(api+'preview',{text:el('sampleQuestion').value.trim()});
    el('sampleResult').textContent=[result.decision,result.reply].filter(Boolean).join(' — ');
  } catch(error) {
    el('sampleResult').textContent=error.message;
  }
});

let editingFaq=null;
function editFaq(entry,question=''){
  editingFaq=entry;el('faqQuestion').value=entry?.question||question;el('faqAnswer').value=entry?.answer||'';
}
function showFaqs(entries){
  const list=el('faqList');list.replaceChildren();
  for(const entry of entries){
    const row=document.createElement('p'),edit=document.createElement('button'),remove=document.createElement('button');
    edit.className=remove.className='secondary';edit.textContent='Edit';remove.textContent='Remove';
    edit.onclick=()=>editFaq(entry);
    remove.onclick=()=>run(async()=>{
      if(!confirm('Remove this approved answer?')) return;
      const result=await call(api+'knowledge',{id:entry.id,remove:true});
      if(editingFaq?.id===entry.id) editFaq(null);
      showFaqs(result.entries);
    });
    row.append(entry.question+' ',edit,' ',remove);list.append(row);
  }
}
el('teach').ontoggle=async()=>{
  if(!el('teach').open || el('desk').hidden)return;
  try{showFaqs((await call(api+'knowledge')).entries);}catch(e){el('notice').textContent=e.message;}
};
el('saveFaq').onclick=()=>run(async()=>{
  const question=el('faqQuestion').value.trim(),answer=el('faqAnswer').value.trim();
  const result=await call(api+'knowledge',{id:editingFaq?.id,previousQuestion:editingFaq?.question,previousAnswer:editingFaq?.answer,question,answer});
  showFaqs(result.entries);editFaq(null);el('sampleQuestion').value=question;el('tester').open=true;
  el('sampleResult').textContent='Answer saved. Run a test with this question or rephrase it.';
});
el('newFaq').onclick=()=>editFaq(null);
if(location.hash==='#teach') el('teach').open=true;
