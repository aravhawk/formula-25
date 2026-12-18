import {V6,type MotorState} from './v6.ts';

declare const sampleRate:number;
declare class AudioWorkletProcessor { readonly port:MessagePort }
declare function registerProcessor(name:string,processor:typeof AudioWorkletProcessor):void;

class Hybrid extends AudioWorkletProcessor{
  motor=new V6(sampleRate);
  constructor(){
    super();
    this.port.onmessage=(event:MessageEvent<MotorState|null>)=>this.motor.set(event.data);
  }
  process(_inputs:Float32Array[][],outputs:Float32Array[][]){
    this.motor.render(outputs[0][0]);return true;
  }
}
registerProcessor('formula-v6',Hybrid);
