/** Work in whole cents so the printed lines always reconcile. */
export function calculateAmounts(amount, commissionRate, gstRate, gstBasis='exclusive', treatment='add') {
  const valid=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max;
  if(!valid(amount,1000000)||!valid(commissionRate,100)||!valid(gstRate,100)) throw new RangeError('Invalid amount or rate');
  if(!['inclusive','exclusive'].includes(gstBasis)||!['deduct','add'].includes(treatment)) throw new RangeError('Invalid basis');
  const cents=Math.round(amount*100);
  const commission=Math.round(cents*commissionRate/100);
  const taxable=cents+(treatment==='add'?commission:0);
  const gst=gstBasis==='inclusive'?Math.round(taxable*gstRate/(100+gstRate)):Math.round(taxable*gstRate/100);
  const subtotal=gstBasis==='inclusive'?taxable-gst:taxable;
  const total=subtotal+gst;
  return {cents,commission,gst,subtotal,total,net:total-commission};
}
