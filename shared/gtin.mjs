export function validGTIN(code){
  if(!/^(?:\d{8}|\d{12,14})$/.test(code))return false;
  return [...code].reverse().reduce((sum,n,i)=>sum+Number(n)*(i%2?3:1),0)%10===0;
}
