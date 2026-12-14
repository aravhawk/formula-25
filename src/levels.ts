import {read,write,clamp} from './data.ts';

export const channels={master:'Master volume',engine:'Power unit',traffic:'Other cars',surface:'Tyres & weather',menu:'Menu sounds'};
export type Channel=keyof typeof channels;
export type Levels=Record<Channel,number>;
export function normalizeLevels(values:Partial<Levels>|null):Levels{
  return Object.fromEntries(Object.keys(channels).map(key=>{
    const v=values?.[key as Channel];
    return [key,v!=null&&Number.isFinite(v)?clamp(Math.round(v/5)*5,0,100):100];
  })) as Levels;
}

export const levels=normalizeLevels(read('levels',null));
export const gainFor=(key:Channel)=>(levels[key]/100)**1.5;
export function saveLevels(values:Partial<Levels>|null){
  Object.assign(levels,normalizeLevels(values));
  return write('levels',levels);
}
