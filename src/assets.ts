import type {RaceEvent,QualifyingTimes,Sprints} from './data.ts';
import type {CircuitData} from './circuit.ts';
export const assetUrl=(name:string)=>'./assets/'+name+'.webp';
const countries='au cn jp bh sa us it mc es ca at gb be hu nl it az sg us mx br us qa ae'.split(' ');
export const flag=(round:number)=>'/assets/flags/'+countries[round-1]+'.svg';
export type BuildingFootprint=[base:number,height:number,station:number,rings:number[][]];

export function seasonData(name:'calendar'):Promise<RaceEvent[]>;
export function seasonData(name:'qualifying'):Promise<QualifyingTimes[]>;
export function seasonData(name:'sprints'):Promise<Sprints>;
export function seasonData(name:'outlines'):Promise<number[][]>;
export function seasonData(name:`buildings-${string}`):Promise<BuildingFootprint[]>;
export function seasonData(name:string):Promise<CircuitData>;
export async function seasonData(name:string):Promise<unknown>{
  const response=await fetch('./season/'+name+'.json');
  if(!response.ok)throw Error('Season resource unavailable: '+name);
  return response.json();
}
