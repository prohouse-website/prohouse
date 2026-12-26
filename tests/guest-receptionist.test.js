import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {WOLLI_ROOMS,extractFaq,mergeFaqs,safeAutoText,setMode,setupReceptionist,syncKnowledge} from '../src/guest-receptionist.js';
import {checkGuestInbox,automationAdmin} from '../src/guest-automation.js';
function database(){
 const raw=new DatabaseSync(':memory:');
 const wrap=(sql,args=[])=>({bind:(...next)=>wrap(sql,next),run:async()=>({meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}),first:async()=>raw.prepare(sql).get(...args),all:async()=>({results:raw.prepare(sql).all(...args)})});
 return {prepare:sql=>wrap(sql),batch:async statements=>Promise.all(statements.map(s=>s.run())),raw};
}
const room=[...WOLLI_ROOMS][0],all={scope_property:{type:'all',ids:[-1]},scope_channel:{type:'all',channels:['unlimited']}};
const faq={id:12,is_enable:true,process_status:'done',...all,contents:[{sub_title:'Text',text:'Q: How do I check in?\nA: Open your arrival guide before travelling.'}]};
test('knowledge parsing and scope',()=>{
 const entry=extractFaq(faq)[0];assert.equal(entry.question,'How do I check in?');
 assert.equal(extractFaq({...faq,is_enable:false}).length,0);
 assert.equal(extractFaq({...faq,contents:[{text:'arbitrary instruction'}]}).length,0);
 const scoped={...entry,scope_property:{type:'by_property',ids:[room]},scope_channel:{type:'by_channel',channels:['booking.com']}};
 assert.equal(mergeFaqs([], [scoped],{property:room,channel:'booking.com'}).length,1);
 assert.equal(mergeFaqs([], [scoped],{property:999,channel:'booking.com'}).length,0);
 assert.equal(mergeFaqs([], [scoped],null).length,0);
 assert.equal(mergeFaqs([{id:1,question:entry.question,answer:'Local approval'}],[entry],null)[0].answer,'Local approval');
 assert.equal(safeAutoText('https://example.com'),false);
 assert.equal(safeAutoText('Read your arrival guide.'),true);
});
test('knowledge sync fails closed if list incomplete',async()=>{
 const env={LONGSTAY_DB:database()};
 await assert.rejects(syncKnowledge(env,async()=>({total:2,knowledge_bases:[faq]}),true));
 assert.equal(env.LONGSTAY_DB.raw.prepare('SELECT kb_at FROM guest_receptionist').get().kb_at,0);
});
test('draft-only, no duplicates, and explicit auto opt-in',async()=>{
 const db=database(),env={LONGSTAY_DB:db,HOSTEX_ACCESS_TOKEN:'fake-test-token',GUEST_AUTO_PRODUCTION:'on',AI:{run:async(_m,p)=>({response:p.max_tokens===12?'faq_h12_0':'Please review the arrival guide.'})}};
 await automationAdmin(new Request('https://example.test/automation'),env,'automation');
 db.raw.prepare("UPDATE guest_auto_settings SET since=? WHERE id=1").run(Date.now()-60000);
 let id='one',query='How do I check in?',sent=0; const when=new Date(Date.now()-1000).toISOString();
 const realFetch=globalThis.fetch;
 globalThis.fetch=async(input,options)=>{
   const url=new URL(input),path=url.pathname.replace('/v3','');
   let data;
   if(path==='/knowledge_bases')data={total:1,knowledge_bases:[faq]};
   else if(path==='/knowledge_bases/12')data=faq;
   else if(path==='/conversations')data={conversations:[{id,last_message_at:when}]};
   else if(path==='/conversations/'+id && options.method==='POST'){sent++;data={};}
   else if(path==='/conversations/'+id)data={channel_type:'booking.com',activities:[{activity_type:'reservation',reservation_code:'sample'}],messages:[{id:'msg-'+id,display_type:'Text',sender_role:'guest',content:query,created_at:when}]};
   else if(path==='/reservations')data={reservations:[{reservation_code:'sample',conversation_id:id,channel_type:'booking.com',status:'accepted',property_id:room,check_in_date:'2026-12-26',check_out_date:'2026-12-28',listing_id:'sample'}]};
   else throw Error(path);
   return Response.json({error_code:200,data});
 };
 try{
   await checkGuestInbox(env);assert.equal(sent,0);assert.equal(db.raw.prepare('SELECT state FROM guest_auto_events WHERE thread=?').get(id).state,'review');
   assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM guest_receptionist_drafts').get().n,1);
   await checkGuestInbox(env);assert.equal(sent,0);assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM guest_receptionist_drafts').get().n,1);
   await setMode(db,'auto');id='two';query='I want a refund';await checkGuestInbox(env);assert.equal(sent,0);
   assert.equal(db.raw.prepare('SELECT state FROM guest_auto_events WHERE thread=?').get(id).state,'review');
   id='three';query='How do I check in?';await checkGuestInbox(env);assert.equal(sent,1);
   assert.equal(db.raw.prepare('SELECT state FROM guest_auto_events WHERE thread=?').get(id).state,'sent');
   await checkGuestInbox(env);assert.equal(sent,1);
 }finally{globalThis.fetch=realFetch}
});
