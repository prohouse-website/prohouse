import { DIRECT_SLOGAN, DIRECT_BOOKING_DISPLAY } from './invoice-brand.js';
/** Draw the same invoice details as the browser preview at 216 dpi for A4 PDF delivery.
 * Browser canvas preserves international guest names without depending on PDF font encoding. */
export async function renderInvoiceImage(invoice,issuer,logo,totals){
 await logo.decode();
 if(!logo.naturalWidth)throw Error('The ProHouse logo could not be loaded. Refresh and try again.');
 const scale=3,W=595,H=842,M=46,R=W-M,inner=W-2*M;
 const sheet=document.createElement('canvas');sheet.width=W*scale;sheet.height=1600*scale;
 const ctx=sheet.getContext('2d');ctx.scale(scale,scale);
 const ink='#23241f',muted='#5d6055',line='#dcdfd5',lime='#e6ff67';
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,1600);ctx.textBaseline='top';
 const money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100);
 const date=v=>new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z'));
 const font=(size=12,bold=false)=>ctx.font=(bold?'700 ':'400 ')+size+'px Arial, "Noto Sans", "Liberation Sans", sans-serif';
 const write=(str,x,y,size=12,bold=false,color=ink,align='left')=>{font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(String(str),x,y);ctx.textAlign='left'};
 function wrap(str,width,size,bold){
  font(size,bold);let rows=[],row='';
  for(const word of String(str??'').split(/\s+/)){
   const candidate=row?row+' '+word:word;
   if(ctx.measureText(candidate).width<=width){row=candidate;continue}
   if(row){rows.push(row);row=''}
   for(const ch of Array.from(word)){if(row&&ctx.measureText(row+ch).width>width){rows.push(row);row=''}row+=ch}
  }
  if(row)rows.push(row);return rows;
 }
 function block(str,x,y,width,size=12,bold=false,color=ink,align='left'){
  for(const row of wrap(str,width,size,bold)){write(row,x,y,size,bold,color,align);y+=size+4}return y;
 }
 const border=y=>{ctx.strokeStyle=line;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(M,y);ctx.lineTo(R,y);ctx.stroke()};
 let y=42;
 const lw=131,lh=lw*logo.naturalHeight/logo.naturalWidth;
 ctx.drawImage(logo,M,y,lw,lh);
 let left=y+lh+12;
 for(const [i,s] of [issuer.name,'ABN '+issuer.abn,issuer.address,issuer.email,issuer.phone,'www.prohouse.com.au'].entries()){
  if(s)left=block(s,M,left,232,i===0?11:10,i===0,i===0?ink:muted);
 }
 let right=block(invoice.doctype,R,y+2,244,29,true,ink,'right')+7;
 right=block(invoice.number,R,right,244,12,true,ink,'right');
 right=block(date(invoice.issue),R,right,244,11,false,muted,'right');
 y=Math.max(left,right)+15;ctx.fillStyle=ink;ctx.fillRect(M,y,inner,2);y+=23;
 const gutter=24,col=(inner-gutter)/2,x2=M+col+gutter;
 write('BILL TO',M,y,10,true,muted);write('BOOKING DETAILS',x2,y,10,true,muted);
 let a=block(invoice.billTo,M,y+18,col,13,true);
 a=block(invoice.email,M,a+2,col,11,false,muted);
 let b=block('Guest: '+invoice.guest,x2,y+18,col,11,true);
 const nights=Math.round((Date.parse(invoice.checkout)-Date.parse(invoice.checkin))/86400000),night=nights+' night'+(nights===1?'':'s');
 b=block(date(invoice.checkin)+' – '+date(invoice.checkout),x2,b+2,col,11);
 b=block(night,x2,b,col,11,false,muted);b=block('Booked via '+invoice.channel,x2,b,col,11,false,muted);
 if(invoice.reference)b=block('Reference: '+invoice.reference,x2,b,col,11,false,muted);
 y=Math.max(a,b)+24;
 ctx.fillStyle='#f0f1e8';ctx.fillRect(M,y,inner,29);write('DESCRIPTION',M+10,y+9,10,true);
 write(invoice.basis==='inclusive'?'INCL. GST (AUD)':'EXCL. GST (AUD)',R-10,y+9,10,true,ink,'right');y+=29;
 function item(label,amount,sub=''){
  const top=y+13;let bottom=block(label,M+10,top,inner-142,12);
  if(sub)bottom=block(sub,M+10,bottom,inner-142,10,false,muted);
  write(money(amount),R-10,top,12,true,ink,'right');y=Math.max(bottom,top+16)+11;border(y);
 }
 item('Accommodation fee',totals.cents,night);
 const commissionLabel='Commission payable to '+invoice.channel+(invoice.commissionAmount==null?' ('+invoice.commission+'%)':'');
 if(invoice.treatment==='add')item(commissionLabel,totals.commission);
 if(invoice.cardTreatment==='add'&&totals.card)item('Card processing fee',totals.card);
 y+=19;
 const tx=R-275;
 function totalRow(label,amount){write(label,tx,y,11);write(money(amount),R,y,12,true,ink,'right');y+=23}
 totalRow('Subtotal (excl. GST)',totals.subtotal);totalRow('GST ('+invoice.gst+'%)',totals.gst);
 ctx.fillStyle=lime;ctx.fillRect(tx-12,y,287,34);write('Total (AUD)',tx,y+9,15,true);write(money(totals.total),R-8,y+9,15,true,ink,'right');y+=52;
 if(invoice.showCommission){
  border(y);y+=13;write('Booking fee reconciliation',M,y,12,true);y+=20;
  const top=y;y=block(commissionLabel,M,y,inner-137,11);
  write('−'+money(totals.commission),R,top,11,true,ink,'right');
  if(totals.card){y+=6;write('Card processing fee',M,y,11);write('−'+money(totals.card),R,y,11,true,ink,'right');y+=17;}
  y+=6;write('ProHouse proceeds after fees',M,y,11,true);write(money(totals.net),R,y,11,true,ink,'right');y+=20;
  y=block('Proceeds shown before GST remittance or other costs.',M,y,inner,10,false,muted)+12;
 }
 border(y);y+=14;
 y=block('All amounts are in Australian dollars. '+(invoice.gst>0?'Total includes '+money(totals.gst)+' GST. ':'')+'For invoice enquiries: '+issuer.email+'.',M,y,inner,10,false,muted)+18;
 if(invoice.includePromo===true){
  const promoRows=wrap(DIRECT_SLOGAN,inner-26,11,true),promoHeight=16+promoRows.length*15+16+13;
  ctx.fillStyle='#f2f5e7';ctx.fillRect(M,y,inner,promoHeight);ctx.fillStyle=lime;ctx.fillRect(M,y,4,promoHeight);
  const promoY=block(DIRECT_SLOGAN,M+13,y+11,inner-26,11,true);
  block(DIRECT_BOOKING_DISPLAY,M+13,promoY+2,inner-26,11,false,ink);
  y+=promoHeight;
 }
 const canvas=document.createElement('canvas');canvas.width=W*scale;canvas.height=H*scale;
 const out=canvas.getContext('2d');out.fillStyle='#ffffff';out.fillRect(0,0,canvas.width,canvas.height);
 const contentHeight=Math.ceil(y+M),fit=Math.min(1,H/contentHeight);
 out.drawImage(sheet,0,0,W*scale,contentHeight*scale,(W*scale-W*scale*fit)/2,0,W*scale*fit,contentHeight*scale*fit);
 return canvas.toDataURL('image/png');
}

