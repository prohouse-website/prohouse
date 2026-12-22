/** Work in whole cents so the printed lines always reconcile. */
export function calculateAmounts(amount, commissionRate, gstRate, gstBasis='exclusive', treatment='add', commissionAmount=null, cardFee=0, cardTreatment='deduct') {
  const valid=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max;
  if(!valid(amount,1000000)||!valid(commissionRate,100)||!valid(gstRate,100)) throw new RangeError('Invalid amount or rate');
  if(!['inclusive','exclusive'].includes(gstBasis)||!['deduct','add'].includes(treatment)) throw new RangeError('Invalid basis');
  if(commissionAmount!==null&&!valid(commissionAmount,1000000)||!valid(cardFee,1000000)||!['add','deduct'].includes(cardTreatment))throw new RangeError('Invalid fee');
  const cents=Math.round(amount*100);
  const commission=commissionAmount===null?Math.round(cents*commissionRate/100):Math.round(commissionAmount*100);
  const card=Math.round(cardFee*100);
  const taxable=cents+(treatment==='add'?commission:0)+(cardTreatment==='add'?card:0);
  const gst=gstBasis==='inclusive'?Math.round(taxable*gstRate/(100+gstRate)):Math.round(taxable*gstRate/100);
  const subtotal=gstBasis==='inclusive'?taxable-gst:taxable;
  const total=subtotal+gst;
  return {cents,commission,gst,subtotal,total,net:total-commission-card,...(card?{card}: {})};
}
