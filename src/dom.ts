import type {Weekend} from './checkpoint.ts';

// These elements live in index.html or in the currently mounted dialog.
// Use document.getElementById directly when probing an optional control.
type Picker<T extends string>=HTMLSelectElement & {value:T};
interface Elements {
  sheet:HTMLDialogElement;
  format:Picker<'gp'|'sprint'>;
  difficulty:Picker<Weekend['difficulty']>;
  distance:Picker<Weekend['distance']>;
  grid:Picker<Weekend['grid']>;
  weather:Picker<Weekend['weather']>;
  country:HTMLImageElement;
  raceArt:HTMLImageElement;
  raceMap:HTMLCanvasElement;
  driverRig:HTMLCanvasElement;
  replaySeek:HTMLInputElement;
  start:HTMLButtonElement;
  school:HTMLButtonElement;
  prev:HTMLButtonElement;
  next:HTMLButtonElement;
  continueSession:HTMLButtonElement;
  mixPlay:HTMLButtonElement;
  wheelRecord:HTMLButtonElement;
  wheelReset:HTMLButtonElement;
  wheelRemove:HTMLButtonElement;
}

export function element<K extends string>(id:K){
  return document.getElementById(id) as K extends keyof Elements ? Elements[K] : HTMLElement;
}

export type ShowDialog=(tag:string,title:string,content:string,after?:(()=>void)|null,kind?:string)=>void;

type Events=WindowEventMap & HTMLElementEventMap & DocumentEventMap & {freeze:Event};
export function listeners(signal:AbortSignal){
  return <T extends EventTarget,K extends keyof Events>(
    target:T,type:K,fn:(event:Events[K] & {currentTarget:T})=>void
  )=>target.addEventListener(type,fn as EventListener,{signal});
}
export type Listen=ReturnType<typeof listeners>;
