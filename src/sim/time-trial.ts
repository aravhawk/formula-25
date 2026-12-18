export interface GhostRecord { time:number; trace:number[] }
const spacing=5;
export function validTrace(a:unknown,time:number,length:number,complete:boolean){
  const size=(Math.ceil(length/spacing)+1)*3;
  if(!Number.isFinite(time)||time<0||!Array.isArray(a)||!a.length||a.length%3||
    a.length>size||complete&&a.length!==size)return false;
  for(let i=0;i<a.length;i+=3){
    if(!Number.isSafeInteger(a[i])||!Number.isSafeInteger(a[i+1])||!Number.isSafeInteger(a[i+2])||
      Math.abs(a[i+1])>5000||Math.abs(a[i+2])>3142||(i===0?a[i]!==0:a[i]<=a[i-3]))return false;
  }
  const remaining=time*1000-a.at(-3);
  return remaining>=-1&&(!complete||remaining<=1);
}
