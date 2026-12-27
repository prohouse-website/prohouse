// NSW statewide public holidays, under the Public Holidays Act 2010.
// Official calendar: https://www.nsw.gov.au/about-nsw/public-holidays
// Special declarations must be kept up to date separately.
const day=(y,m,d)=>new Date(Date.UTC(y,m-1,d));
const iso=d=>d.toISOString().slice(0,10);
const shift=(d,n)=>new Date(d.getTime()+n*86400000);
const weekday=d=>d.getUTCDay();
const monday=(y,m,n)=>{const first=day(y,m,1);return shift(first,(8-weekday(first))%7+7*(n-1))};
const cache=new Map();
export function sydneyToday(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)}
export function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value}
export function nswPublicHolidays(y){
 if(cache.has(y))return cache.get(y);
 const h=new Map(),add=(d,name)=>h.set(iso(d),name);
 const ny=day(y,1,1);add(ny,"New Year's Day");if(weekday(ny)===6||weekday(ny)===0)add(monday(y,1,1),"New Year's Day (observed)");
 const aus=day(y,1,26);add(weekday(aus)===6?shift(aus,2):weekday(aus)===0?shift(aus,1):aus,'Australia Day');
 // Gregorian Easter Sunday (Meeus/Jones/Butcher).
 const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),j=(19*a+b-d-g+15)%30,k=Math.floor(c/4),l=c%4,p=(32+2*e+2*k-j-l)%7,q=Math.floor((a+11*j+22*p)/451),v=j+p-7*q+114;
 const easter=day(y,Math.floor(v/31),v%31+1); for(const [offset,name] of [[-2,'Good Friday'],[-1,'Easter Saturday'],[0,'Easter Sunday'],[1,'Easter Monday']])add(shift(easter,offset),name);
 add(day(y,4,25),'Anzac Day');
 if(y===2026)add(day(y,4,27),'Anzac Day (additional holiday)');
 if(y===2027)add(day(y,4,26),'Anzac Day (additional holiday)');
 add(monday(y,6,2),"King's Birthday");add(monday(y,10,1),'Labour Day');
 const christmas=day(y,12,25),boxing=day(y,12,26);add(christmas,'Christmas Day');add(boxing,'Boxing Day');
 if(weekday(christmas)===6||weekday(christmas)===0)add(shift(christmas,2),'Christmas Day (observed)');
 if(weekday(boxing)===6||weekday(boxing)===0)add(shift(boxing,2),'Boxing Day (observed)');
 cache.set(y,h);return h;
}
export function holidayName(value){return validDate(value)?nswPublicHolidays(Number(value.slice(0,4))).get(value)||'':''}
export function requestDateError(value,today=sydneyToday()){if(!validDate(value)||value<=today)return 'Choose a valid requested date from tomorrow onwards.';const holiday=holidayName(value);return holiday?'Requested dates are unavailable on NSW public holidays ('+holiday+'). Choose another date.':''}
