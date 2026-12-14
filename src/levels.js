import {read,write,clamp} from './data.js';

export const channels={master:'Master volume',engine:'Power unit',traffic:'Other cars',surface:'Tyres & weather',menu:'Menu sounds'};
export function normalizeLevels(values){
  return Object.fromEntries(Object.keys(channels).map(key=>{
    const v=values?.[key];
    return [key,Number.isFinite(v)?clamp(Math.round(v/5)*5,0,100):100];
  }));
}

export const levels=normalizeLevels(read('levels',null));
export const gainFor=key=>(levels[key]/100)**1.5;
export function saveLevels(values){
  Object.assign(levels,normalizeLevels(values));
  return write('levels',levels);
}
