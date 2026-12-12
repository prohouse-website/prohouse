const MAX_PROOF_BYTES=5*1024*1024;
const CHUNK_SIZE=768*1024;
const EMPLOYMENT=['Employed','Self-employed','Student','Retired','Other or not currently employed'];
const PROOF_TYPES={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};

async function proofKey(env,agreementId){
 if(!env.RENTAL_PROOF_KEY)throw Error('Private income document storage is unavailable.');
 const encoder=new TextEncoder();
 const base=await crypto.subtle.importKey('raw',encoder.encode(env.RENTAL_PROOF_KEY),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({
  name:'HKDF',hash:'SHA-256',salt:encoder.encode(agreementId),info:encoder.encode('prohouse-rental-income-proof-v1')
 },base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

export async function readRentalApplication(req,env,id){
 if(!req.headers.get('Content-Type')?.startsWith('multipart/form-data;'))
  throw Error('Complete the applicant details and attach proof of income.');
 const reader=req.body?.getReader();
 if(!reader)throw Error('Application data is required.');
 const parts=[];
 let total=0;
 while(true){
  const {value,done}=await reader.read();
  if(done)break;
  total+=value.byteLength;
  if(total>MAX_PROOF_BYTES+400000){
   await reader.cancel();
   throw Error('The application upload is too large. Use a file of 5 MB or less.');
  }
  parts.push(value);
 }
 const form=await new Response(new Blob(parts),{headers:{'Content-Type':req.headers.get('Content-Type')}}).formData();
 const body=JSON.parse(form.get('agreement')||'{}');
 const file=form.get('incomeProof');
 const employment=String(body.employment||'');
 const incomeSource=String(body.incomeSource||'').trim();
 if(!EMPLOYMENT.includes(employment)||!incomeSource||incomeSource.length>160)
  throw Error('Enter your employment status and main source of income.');
 if(typeof file?.arrayBuffer!=='function'||!PROOF_TYPES[file.type]||file.size<8||file.size>MAX_PROOF_BYTES)
  throw Error('Upload one payslip or other proof of ability to pay as a PDF, JPEG or PNG (up to 5 MB).');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const magic=Array.from(bytes.subarray(0,8)).join(',');
 const expected={'application/pdf':'37,80,68,70,45','image/jpeg':'255,216,255','image/png':'137,80,78,71,13,10,26,10'};
 if(!magic.startsWith(expected[file.type]))throw Error('The proof of income file could not be read.');
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await proofKey(env,id),bytes));
 return {body,employment,incomeSource,encrypted,iv,type:file.type};
}

export function applicationStatements(db,id,tokenHash,signedAt,application){
 const {employment,incomeSource,encrypted,iv,type}=application;
 const statements=[db.prepare(
  'UPDATE rental_v2_intake SET employment=?,income_source=?,proof_type=?,proof_iv=?,submitted_at=? WHERE agreement_id=? AND submitted_at IS NULL AND EXISTS (SELECT 1 FROM rental_v2_agreements WHERE id=? AND guest_token_hash=? AND guest_signed_at=?)'
 ).bind(employment,incomeSource,type,iv,signedAt,id,id,tokenHash,signedAt)];
 for(let offset=0,part=0;offset<encrypted.length;offset+=CHUNK_SIZE,part++){
  statements.push(db.prepare(
   'INSERT INTO rental_v2_income_chunks (agreement_id,part,ciphertext) SELECT agreement_id,?,? FROM rental_v2_intake WHERE agreement_id=? AND submitted_at=?'
  ).bind(part,encrypted.slice(offset,offset+CHUNK_SIZE),id,signedAt));
 }
 return statements;
}

export async function downloadIncomeProof(env,intake){
 if(!intake?.proof_type||Date.parse(intake.submitted_at)<Date.now()-30*86400000)return null;
 const id=intake.agreement_id;
 const {results}=await env.LONGSTAY_DB.prepare(
  'SELECT ciphertext FROM rental_v2_income_chunks WHERE agreement_id=? ORDER BY part'
 ).bind(id).all();
 if(!results.length)return null;
 const encrypted=await new Blob(results.map(row=>new Uint8Array(row.ciphertext))).arrayBuffer();
 const proof=await crypto.subtle.decrypt(
  {name:'AES-GCM',iv:new Uint8Array(intake.proof_iv)},await proofKey(env,id),encrypted
 );
 return new Response(proof,{headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Content-Type':'application/octet-stream',
  'Content-Disposition':'attachment; filename="ProHouse-income-proof.'+PROOF_TYPES[intake.proof_type]+'"'
 }});
}

export async function cleanRentalIncomeProof(env){
 if(!env.LONGSTAY_DB)return;
 const cutoff=new Date(Date.now()-30*86400000).toISOString();
 await env.LONGSTAY_DB.prepare(
  'DELETE FROM rental_v2_income_chunks WHERE agreement_id IN (SELECT agreement_id FROM rental_v2_intake WHERE submitted_at<?)'
 ).bind(cutoff).run();
}
