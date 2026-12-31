import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const REFUND_POLICY_VERSION='2026-12-31-v4';
const oldVersion='2026-12-27-v2';
const policies={
 [REFUND_POLICY_VERSION]:[
  'Change of mind: Request a refund before the service is provided. A 5% admin fee applies.',
  'If ProHouse cannot provide the service, you receive a full refund for the undelivered service with no admin fee.',
  'Your rights under Australian Consumer Law are unchanged.'
 ],
 ['2026-12-31-v3']:[
  'Change of mind: Request a refund before the service is provided. A minimum 10% admin fee applies where reasonable and lawful. Any higher fee must be agreed with you first.',
  'If ProHouse cannot provide the service, you receive a full refund for the undelivered service with no admin fee.',
  'Your rights under Australian Consumer Law are unchanged.'
 ],
 [oldVersion]:[
  'If you change your mind before the service has been provided, you may request a refund. A minimum 10% administration fee applies to change-of-mind refunds, where reasonable and permitted by law. Any higher fee will be disclosed and agreed with you before it is applied.',
  'If ProHouse cannot provide a service you paid for, we will refund the amount paid for the undelivered service without an administration fee.',
  'This policy does not limit your rights under Australian Consumer Law.'
 ]
};
export const validPolicy=version=>Object.hasOwn(policies,version);
export const refundPolicy=version=>policies[validPolicy(version)?version:oldVersion];
const money=c=>'AUD '+(c/100).toFixed(2);
const paidDate=value=>new Intl.DateTimeFormat('en-AU',{dateStyle:'medium',timeStyle:'short',timeZone:'Australia/Sydney'}).format(new Date(value));
export function receiptDetails(order){
 return {
  ref:order.ref,guest:order.guest,room:order.room,paid:paidDate(order.paid_at),method:order.method==='payid'?'PayID':'Card',
  items:JSON.parse(order.items).map(i=>({label:i.qty+' x '+i.name,amount:money(i.cents*i.qty)})),
  subtotal:money(order.subtotal),discount:order.subtotal>order.total?money(order.subtotal-order.total):null,total:money(order.total),
  policy:refundPolicy(order.policy_version)
 };
}
export function receiptText(order){
 const r=receiptDetails(order);
 return [
  'ProHouse Australia | Payment receipt','Order: '+r.ref,'Paid: '+r.paid,'Guest: '+r.guest,'Room: '+r.room,'Payment method: '+r.method,'',
  ...r.items.map(i=>i.label+' — '+i.amount),'Subtotal: '+r.subtotal,...(r.discount?['PayID discount: -'+r.discount]:[]),'Amount paid: '+r.total,'Balance due: AUD 0.00','',
  'REFUND POLICY',...r.policy,'','Service timing is subject to availability.','Questions? hi@prohouse.com.au'
 ].join('\n');
}
// Standard PDF fonts cover Western characters; transliterate diacritics and substitute
// unsupported glyphs rather than failing to issue a receipt. Email retains the original name.
const pdfSafe=(s,font)=>Array.from(String(s).replace(/[\r\n\t]+/g,' ').normalize('NFKD').replace(/\p{M}/gu,'').replace(/[Đđ]/g,x=>x==='Đ'?'D':'d')).map(c=>{try{font.encodeText(c);return c}catch{return '?'}}).join('');
export async function receiptPdf(order){
 const r=receiptDetails(order),doc=await PDFDocument.create();
 const normal=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const ink=rgb(.13,.15,.12),muted=rgb(.36,.39,.34),line=rgb(.82,.84,.79),lime=rgb(.9,1,.4);
 const W=595.28,H=841.89,M=45,right=W-M,width=W-2*M;
 let page,y;
 function start(){
  page=doc.addPage([W,H]);page.drawRectangle({x:M,y:H-62,width:100,height:5,color:lime});
  page.drawText('ProHouse Australia',{x:M,y:H-48,size:16,font:bold,color:ink});
  page.drawText('PAYMENT RECEIPT',{x:M,y:H-91,size:23,font:bold,color:ink});
  y=H-118;
 }
 const ensure=h=>{if(y-h<45)start()};
 function wrap(text,font,size,max){
  const words=pdfSafe(text,font).split(/\s+/),rows=[];let row='';
  const push=()=>{if(row){rows.push(row);row=''}};
  for(let word of words){while(font.widthOfTextAtSize(word,size)>max){push();let end=1;while(end<word.length&&font.widthOfTextAtSize(word.slice(0,end+1),size)<=max)end++;rows.push(word.slice(0,end));word=word.slice(end)}const next=row?row+' '+word:word;if(font.widthOfTextAtSize(next,size)>max){push();row=word}else row=next}push();return rows;
 }
 function paragraph(text,{font=normal,size=11,color=ink,after=5}={}){
  for(const row of wrap(text,font,size,width)){ensure(size+6);page.drawText(row,{x:M,y,size,font,color});y-=size+5}y-=after;
 }
 function rule(){ensure(16);page.drawLine({start:{x:M,y},end:{x:right,y},thickness:1,color:line});y-=16}
 function item(label,amount,emphasis=false){
  const font=emphasis?bold:normal,size=emphasis?13:11,amountWidth=font.widthOfTextAtSize(amount,size),rows=wrap(label,font,size,width-amountWidth-20);
  ensure((size+5)*Math.max(1,rows.length)+5);page.drawText(amount,{x:right-amountWidth,y,size,font,color:ink});
  for(const row of rows){page.drawText(row,{x:M,y,size,font,color:ink});y-=size+5}y-=4;
 }
 start();paragraph('Order '+r.ref,{font:bold,size:14});paragraph('Paid: '+r.paid);paragraph('Guest: '+r.guest);paragraph('Room: '+r.room+'  |  Payment: '+r.method);y-=5;rule();
 for(const i of r.items)item(i.label,i.amount);rule();item('Subtotal',r.subtotal);if(r.discount)item('PayID discount','-'+r.discount);item('Amount paid',r.total,true);item('Balance due','AUD 0.00');y-=6;
 ensure(100);rule();paragraph('REFUND POLICY',{font:bold,size:16,after:7});for(const p of r.policy)paragraph(p,{after:8});
 paragraph('Service timing is subject to availability.',{color:muted});paragraph('Questions? hi@prohouse.com.au',{color:muted});
 doc.setTitle('ProHouse payment receipt '+r.ref);return doc.save();
}
