import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

// The PDF drawing interface is faked here so the test exercises state and
// delivery without depending on file rendering or external services.
const pdfStub=`
 export const StandardFonts={},rgb=()=>({});
 export const PDFDocument={async create(){
  const pages=[];
  return {
   setTitle(){},setAuthor(){},setSubject(){},
   async embedFont(){return {widthOfTextAtSize:(text,size)=>text.length*size*.5}},
   async embedPng(){return {width:10,height:10}},
   addPage(){const page={drawLine(){},drawText(){},drawImage(){},drawRectangle(){}};pages.push(page);return page;},
   getPages(){return pages},getPageCount(){return pages.length},async save(){return new Uint8Array([37,80,68,70,45])}
  };
 }};
`;
registerHooks({resolve(specifier, context, nextResolve) {
 if(specifier==='pdf-lib')return {url:'data:text/javascript,'+encodeURIComponent(pdfStub),shortCircuit:true};
 return nextResolve(specifier,context);
}});
const {rentalV2}=await import('../src/rental-v2.js');
const database=new DatabaseSync(':memory:');
const schema=readFileSync('schema/rental-v2.sql','utf8');
database.exec(schema);
database.exec(schema);
const env={
 RENTAL_V2_SENDING_ENABLED:'true',
 RESEND_API_KEY:'test',
 RENTAL_PROOF_KEY:'test-private-encryption-key',
 RENTAL_APPLICATIONS_ENABLED:'true',
 LONGSTAY_DB:{async batch(operations){
  database.exec('BEGIN');
  try{
   const results=[];
   for(const statement of operations)results.push(await statement.run());
   database.exec('COMMIT');
   return results;
  }catch(e){database.exec('ROLLBACK');throw e;}
 },prepare(sql) {
  return {bind(...values) {
   const statement=database.prepare(sql);
   return {first:async()=>statement.get(...values)??null,all:async()=>({results:statement.all(...values)}),run:async()=>({meta:statement.run(...values)})};
  }};
 }}
};
const digest=value=>createHash('sha256').update(value).digest('hex');
const session='a'.repeat(64);
const origin='https://preview.example';
const id='agreement-test';
const schedule={property:'Test property, NSW',area:'Room',rent:'300',frequency:'Fortnightly',start:'2027-01-01',period:'Guest chooses',end:'',internet:'Included',utilities:'Included',payid:'owner@example.test',provider:'ProHouse',owneremail:'owner@example.test'};
database.prepare('INSERT INTO rental_v2_auth VALUES (?,?,?,?)').run(digest(session),'owner_session','2099-01-01','2026-12-06');
database.prepare('INSERT INTO rental_v2_agreements (id,status,clauses_json,schedule_json,guest_email,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
 .run(id,'draft','[]',JSON.stringify(schedule),'guest@example.test','2026-12-06','2026-12-06');
const call=(path,body,token=session,requestOrigin=origin)=>rentalV2(new Request(origin+'/api/rental-v2/'+path,{
 method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,Origin:requestOrigin,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},
 ...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})
}),env);
const ownerGet=async()=> (await (await call('owner/get?id='+id)).json()).compliance;
let deliveries=[];
globalThis.fetch=async (url,options)=>{
 assert.equal(url,'https://api.resend.com/emails');
 deliveries.push(JSON.parse(options.body));
 return new Response(null,{status:200});
};
const agreementId={agreementId:id};
const approve={...agreementId,occupancyType:'nsw-registrable-boarding-house',reference:'TEST-NSW-01',confirmed:true,fingerprint:(await ownerGet()).fingerprint};
assert.equal((await call('owner/send',agreementId)).status,409);
assert.equal((await call('owner/approve',approve,'b'.repeat(64))).status,403);
assert.equal((await call('owner/approve',approve,session,'https://unrelated.example')).status,403);
assert.equal((await call('owner/approve',{...approve,occupancyType:'residential-tenancy'})).status,400);
assert.equal((await call('owner/approve',{...approve,reference:' '})).status,400);
assert.equal((await call('owner/approve',{...approve,confirmed:false})).status,400);
assert.equal((await call('owner/approve',{...approve,fingerprint:'stale'})).status,409);
assert.equal((await call('owner/approve',approve)).status,200);
assert.equal((await ownerGet()).approval.reference,approve.reference);
assert.equal((await call('owner/approve',approve)).status,409);
env.RENTAL_V2_SENDING_ENABLED='false';
assert.equal((await call('owner/send',agreementId)).status,409);
assert.equal(deliveries.length,0);
env.RENTAL_V2_SENDING_ENABLED='true';
assert.equal((await call('owner/send',agreementId)).status,200);
assert.equal(deliveries.length,2);
const guestToken=deliveries[0].text.match(/#guest=([a-f0-9]+)/)[1];
assert.equal((await call('guest/get',null,guestToken)).status,200);


const proof='%PDF-1.4 synthetic proof';
function application(count,secondEmail){
 const form=new FormData();
 form.append('agreement',JSON.stringify({
  signature:'data:image/png;base64,'+'A'.repeat(200),consent:true,paymentAcknowledged:true,
  period:'3 months',employment:'Employed',incomeSource:'Wages',applicantCount:count,secondEmail
 }));
 form.append('incomeProof',new Blob([proof],{type:'application/pdf'}),'test.pdf');
 return form;
}
const assignIdentity=database.prepare('UPDATE rental_v2_agreements SET identity_session_id=?,guest_full_name=?,guest_dob=? WHERE id=?');
assignIdentity.run('primary-id','First Applicant','1990-01-01',id);
const deliver=globalThis.fetch;
globalThis.fetch=(url,options)=>{
 if(!url.startsWith('https://verification.didit.me/'))return deliver(url,options);
 const name=url.includes('primary-id')?'First Applicant':'Second Applicant';
 return Promise.resolve(Response.json({status:'Approved',id_verifications:[{full_name:name,date_of_birth:'1990-01-01'}],liveness_checks:[{}],face_matches:[{}]}));
};
const detail=async()=> (await (await call('owner/get?id='+id)).json());
assert.equal((await call('guest/sign',{},guestToken)).status,400);
assert.equal((await call('guest/sign',application(2,'guest@example.test'),guestToken)).status,400);
assert.equal((await call('guest/sign',application(2,'second@example.test'),guestToken)).status,200);
const firstSigned=await detail();
assert.equal(firstSigned.progress.applicant2,'invited');
assert.equal(firstSigned.applications[0].employment,'Employed');
const provider={...agreementId,signature:'data:image/png;base64,'+'B'.repeat(200),consent:true,applicationsReviewed:true};
assert.equal((await call('owner/sign',provider)).status,409);
const secondMail=deliveries.find(m=>m.to.includes('second@example.test'));
assert.ok(secondMail);
const secondToken=secondMail.text.match(/#guest=([a-f0-9]+)/)[1];
assert.notEqual(secondToken,guestToken);
const secondView=await (await call('guest/get',null,secondToken)).json();
assert.equal(secondView.applicantNumber,2);
assert.equal(secondView.agreement.schedule.period,'3 months');
assert.equal(secondView.applications,undefined);
assert.equal((await call('owner/income-proof?id='+id,null,secondToken)).status,403);
assert.equal(await (await call('owner/income-proof?id='+id)).text(),proof);
assert.doesNotMatch(Buffer.from(database.prepare('SELECT ciphertext FROM rental_v2_income_chunks WHERE agreement_id=?').get(id).ciphertext).toString(),/synthetic proof/);
assignIdentity.run('second-id','Second Applicant','1990-01-01',firstSigned.second.id);
assert.equal((await call('guest/sign',application(undefined,undefined),secondToken)).status,200);
assert.equal((await detail()).progress.applicant2,'signed');
assert.equal((await call('owner/sign',{...provider,applicationsReviewed:false})).status,409);
assert.equal((await call('owner/sign',provider)).status,200);
for(const token of [guestToken,secondToken]){
 assert.equal((await (await call('guest/get',null,token)).json()).progress.prohouseSigned,true);
}
assert.equal(deliveries.filter(m=>m.subject.startsWith('ACTION REQUIRED: Pay first week rent')).length,3);
console.log('Joint application workflow passed.');
