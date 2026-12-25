const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const parts=ms=>Object.fromEntries(formatter.formatToParts(ms).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
const utc=p=>Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
export function addCalendarMonths(ms,months){
  if(!Number.isFinite(ms)||!Number.isInteger(months)||months<1||months>12)throw new Error('Ingresá entre 1 y 12 meses calendario.');
  const p=parts(ms),index=p.year*12+p.month-1+months,target={...p,year:Math.floor(index/12),month:index%12+1};target.day=Math.min(p.day,new Date(Date.UTC(target.year,target.month,0)).getUTCDate());
  const expected=utc(target);let value=expected;for(let i=0;i<4;i++){const difference=expected-utc(parts(value));value+=difference;if(!difference)break;}return value+new Date(ms).getUTCMilliseconds();
}
