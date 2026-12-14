export const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
export const mod=(v:number,n:number)=>((v%n)+n)%n;
// Max Verstappen's 2025 Oracle Red Bull Racing RB21.
export const DRIVER={id:'YOU',code:'VER',number:1,name:'Max Verstappen',team:'red_bull',entrant:'Oracle Red Bull Racing'} as const;
export const RB21={id:'rb21',model:'RB21',vmax:338,mass:800,kw:650,grip:2.0,aero:.0007,brake:19.8,gears:8};
export const colors={mclaren:'#ff850e',ferrari:'#e73835',red_bull:'#274996',mercedes:'#12c6b7',williams:'#369cf7',rb:'#6c83ff',haas:'#cdcfd4',aston_martin:'#078369',alpine:'#f18db7',sauber:'#63da39'};
export type Team=keyof typeof colors;
export type CarSpec=typeof RB21;
export interface Entrant { id:string; name:string; team:Team }
export interface RaceEvent {
  round:number;
  name:string;
  city:string;
  circuit:string;
  date:string;
  length:number;
  laps:number;
  land:'park'|'arena'|'hills'|'desert'|'coast'|'marina'|'forest'|'harbour'|'island'|
    'alpine'|'airfield'|'dunes'|'city'|'prairie'|'stadium'|'strip';
  light:'day'|'night'|'dusk';
  grid:Entrant[];
  reference:number;
  sprint?:boolean;
}
export type QualifyingTimes=Record<string,number>;
export type Sprints=Record<number,{laps:number;grid:string[]}>;

export const points=[25,18,15,12,10,8,6,4,2,1];
export function formatTime(t:number|null|undefined){
  if(t==null||!Number.isFinite(t))return '—';
  const ms=Math.round(Math.abs(t)*1000);
  const minutes=Math.floor(ms/60000),hours=Math.floor(minutes/60);
  const clock=hours?hours+':'+String(minutes%60).padStart(2,'0'):minutes;
  return (t<0?'−':'')+clock+':'+(ms%60000/1000).toFixed(3).padStart(6,'0');
}
export function read<T>(key:string,fallback:T):T{try{const value=localStorage.getItem('formula25.v1.'+key);return value===null?fallback:JSON.parse(value)??fallback;}catch{return fallback;}}
export function write(key:string,value:unknown){
  try{localStorage.setItem('formula25.v1.'+key,JSON.stringify(value));return true;}
  catch{return false;}
}
