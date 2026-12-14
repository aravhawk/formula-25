import type {Listen} from './dom.ts';
import {clamp} from './data.ts';

// One thumb can move the wheel through centre and countersteer without
// lifting. Give the middle a small dead zone and finer adjustment.
export function thumbSteer(x:number,left:number,width:number){
  const t=(x-left)*2/Math.max(1,width)-1;
  return Math.sign(t)*clamp((Math.abs(t)-.065)/.70,0,1)**1.35;
}

// A tap always gives a full pedal. Slide up to lift progressively, then
// back to the starting height to regain full pressure.
export function pedalPressure(y:number,start:number,height:number){
  return clamp(1+(y-start+4)/Math.max(64,height),0,1);
}

type Pedal='throttle'|'brake';
interface TouchPoint {
  key:string;
  slider:boolean;
  left:number;
  width:number;
  height:number;
  start:number;
  value:number;
}

export class TouchControls{
  active=new Map<number,TouchPoint>();
  wheel:HTMLElement;
  pedals:HTMLElement[];
  buttons=new Set<string>();
  steer:number;
  throttle:number;
  brake:number;
  constructor(root:HTMLElement,on:Listen){
    this.wheel=root.querySelector('[data-drive=left]')!.parentElement!;
    this.pedals=['throttle','brake'].map(key=>root.querySelector<HTMLElement>('[data-drive='+key+']')!);

    this.steer=this.throttle=this.brake=0;
    for(const b of root.querySelectorAll<HTMLElement>('[data-drive]')){
      const action=b.dataset.drive!;
      const steer=action==='left'||action==='right',pedal=this.pedals.includes(b);
      const move=(e:PointerEvent)=>{
        const p=this.active.get(e.pointerId);
        if(!p)return;
        if(steer)p.value=thumbSteer(e.clientX,p.left,p.width);
        else if(pedal)p.value=pedalPressure(e.clientY,p.start,p.height);
        this.read();
      };
      on(b,'pointerdown',e=>{
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        const {left,width,height}=(steer?this.wheel:b).getBoundingClientRect();
        this.active.set(e.pointerId,{key:steer?'steer':action,slider:steer||pedal,left,width,height,start:e.clientY,value:0});
        move(e);
      });
      if(steer||pedal)on(b,'pointermove',move);
      const release=(e:PointerEvent)=>{if(this.active.delete(e.pointerId))this.read();};
      for(const type of ['lostpointercapture','pointercancel','pointerup'] as const)on(b,type,release);
    }
  }
  clear(){this.active.clear();this.read();}
  read(){
    this.steer=this.throttle=this.brake=0;this.buttons.clear();
    let steering=false;
    for(const {key,value,slider} of this.active.values()){
      if(key==='steer'){this.steer=value;steering=true;}
      else if(slider)this[key as Pedal]=Math.max(this[key as Pedal],value);
      else this.buttons.add(key);
    }
    this.wheel.classList.toggle('steering',steering);
    if(steering)this.wheel.style.setProperty('--steer',String(this.steer));
    for(const b of this.pedals){
      const value=this[b.dataset.drive as Pedal];
      b.classList.toggle('down',value>0);
      if(value)b.style.setProperty('--pressure',String(value));
    }
  }
}
