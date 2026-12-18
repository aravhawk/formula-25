// One 720-degree cycle carries six exhaust events. Keep all oscillators
// continuous across blocks and interpolate telemetry at the audio rate.
export interface MotorState {
  rpm:number;load:number;gear:number;cut:boolean;electric:number;rate:number;
}
const tau=2*Math.PI;
const idle:MotorState={rpm:0,load:0,gear:0,cut:false,electric:0,rate:1};
export class V6{
  target=idle;
  rpm=0;
  load=0;
  electric=0;
  spool=0;
  cycle=0;
  compressor=0;
  inverter=0;
  gate=0;
  blip=0;
  interruption=0;
  crackle=0;
  seed=937;
  hz:number;
  slew:number;
  spoolSlew:number;
  release:number;
  decay:number;
  constructor(hz:number){
    this.hz=hz;
    this.slew=1-Math.exp(-1/(.008*hz));
    this.spoolSlew=1-Math.exp(-1/(.124*hz));
    this.release=Math.exp(-1/(.055*hz));
    this.decay=Math.exp(-1/(.006*hz));
  }
  set(next:MotorState|null){
    if(!next){
      this.target=idle;this.rpm=this.load=this.gate=this.spool=this.crackle=this.blip=this.interruption=this.electric=0;
      return;
    }
    const prev=this.target;
    if(prev.gear&&prev.gear!==next.gear){
      if(next.gear<prev.gear)this.blip=1;
      this.interruption=this.hz*(this.blip>.8?.009:.032);
      this.crackle=.51;
    }
    this.gate=Math.max(this.gate,this.spool*(prev.load-next.load));
    this.target=next;
  }
  render(out:Float32Array){
    const {rpm,load,cut,rate,electric}=this.target;
    if(!rpm){out.fill(0);return;}
    for(let i=0;i<out.length;i++){
      this.rpm+=(rpm-this.rpm)*this.slew;
      this.load+=(load-this.load)*this.slew;
      this.electric+=(electric-this.electric)*this.slew;
      const speed=this.rpm/13350,fuel=Math.max(this.blip,this.load);
      this.spool+=(speed*(.28+.72*fuel)-this.spool)*this.spoolSlew;
      const dt=rate/this.hz;
      this.cycle=(this.cycle+dt*this.rpm*(1+.092*this.blip)/120)%1;
      this.compressor=(this.compressor+dt*(540+this.spool*2040))%1;
      this.inverter=(this.inverter+dt*(342+this.rpm*(this.electric<0?.098:.128)))%1;
      const phase=tau*this.cycle;
      const noise=((this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0)/2147483648)-1;
      const spark=phase*6+.117*Math.sin(phase*3)+.048*Math.sin(phase*2);
      const bank=.23*Math.sin(phase*3)+.095*Math.sin(phase*2);
      const pulse=.36*Math.sin(spark)+.24*Math.sin(2*spark+.34)+.18*Math.sin(3*spark-.2);
      const scream=.11*Math.sin(5*spark)+.078*Math.sin(7*spark)+.052*Math.sin(9*spark+noise*.27);
      const engaged=cut||this.interruption>0?.12:1;
      if(this.interruption>0)this.interruption--;
      const firing=(bank+pulse+speed*scream+noise*.043)*(.34+.67*fuel)*engaged;
      const boost=Math.sin(this.compressor*tau)*(.042*this.spool+.071*this.gate)+noise*this.gate*.15;
      const motor=Math.sin(this.inverter*tau)*Math.abs(this.electric)*.068;
      if(fuel<.12&&speed>.52&&noise>1-25/this.hz)this.crackle=.16+.36*speed;
      out[i]=Math.tanh(firing+boost+motor+noise*this.crackle);
      this.gate*=this.release;this.blip*=this.release;this.crackle*=this.decay;
    }
  }
}
