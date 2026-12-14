import type {PlayerCar,RaceCar} from './field.ts';
import {colors} from './data.ts';
import {compounds} from './setup.ts';

export interface Projection { x:number; y:number; k:number }
export type PaintedCar=Pick<RaceCar,'distance'|'offset'|'speed'> & Partial<Pick<RaceCar,'team'|'tyre'|'id'|'drs'|'renderOffset'>>;
type Paint=string|CanvasGradient;

// Draw in units of metres at the car's projected axle. Retain the tyre
// widths, rear light, shadow and rear-wing movement on the Canvas path.
export function drawCar(c:CanvasRenderingContext2D,p:Projection,car:PaintedCar,wet:number|boolean,clock:number,ghost=false,front=false){
  const k=p.k;
  if(k<.5)return;
  c.save();c.translate(p.x,p.y);c.scale(k,k);
  const paint=ghost?'#7af1ff':car.team&&colors[car.team]||'#586389';
  if(ghost)c.globalAlpha=.44;
  const box=(x:number,y:number,w:number,h:number,color:Paint)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const oval=(x:number,y:number,rx:number,ry:number,color:Paint)=>{
    c.fillStyle=color;c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);c.fill();
  };
  oval(0,.01,1.19,.15,'#070a10a6');
  if(wet&&!front){
    box(-.88,.04,1.76,.52,'#0c0e1630');
    box(-.04,.04,.08,.46,'#ff55482a');
  }
  if(front){
    oval(0,-.85,.54,.47,'#0b1424');
    oval(0,-1.03,.17,.31,'#b11726');
    oval(0,-1.22,.095,.11,'#ffca45');
    box(-.15,-1.35,.30,.06,'#0a0d14');
    for(const side of [-1,1]){
      oval(.54*side,-.73,.26,.29,'#132345');
      oval(.53*side,-.82,.17,.17,'#293c5b');
    }
  }
  box(-.72,-.39,1.44,.31,paint);
  box(-.53,-.26,1.06,.22,'#0c111a');
  if(k>15)for(let j=0;j<8;j++)box(-.5+j*.14,-.27,.018,.25,'#262b35');
  for(const side of [-1,1]){
    const x=side*.8;
    if(k>15){
      const gradient=c.createLinearGradient(x-.21,-.5,x+.21,-.5);
      gradient.addColorStop(0,'#090d13');gradient.addColorStop(.55,'#363840');gradient.addColorStop(1,'#0c0d11');
      c.fillStyle=gradient;c.beginPath();c.roundRect(x-.22,-.72,.44,.72,.072);c.fill();
      box(x-.2*side,-.652,.012,.44,car.tyre&&compounds[car.tyre]?.color||'#ffd345');
      if(wet)for(let i=0;i<3;i++)box(x-.11+.11*i,-.70,.02,.67,'#0c1015');
      for(const y of [-.55,-.41]){
        c.beginPath();c.moveTo(0,y);c.lineTo(.62*side,y+.1);c.strokeStyle='#0a0c14';c.lineWidth=.027;c.stroke();
      }
    }else box(x-.22,-.72,.44,.72,'#171a20');
    if(!front)box(.54*side,-1.01,.044,.38,'#11151c');
  }
  if(front){
    oval(0,-.84,.27,.24,'#090c12');
    oval(0,-.8,.127,.139,'#f3c762');
    box(-.13,-.84,.26,.08,'#162c4c');
    box(-.026,-.96,.052,.4,'#101521');
    for(let j=0;j<3;j++)box(-.99,-.11-j*.06,1.98,.047,j===1?paint:'#0b1017');
    c.fillStyle=paint;c.beginPath();c.moveTo(-.27,-.63);c.lineTo(.27,-.63);
    c.lineTo(.095,-.18);c.lineTo(-.095,-.18);c.closePath();c.fill();
    if(k>30)box(-.075,-.49,.15,.04,'#fff');
    c.restore();return;
  }
  box(-.15,-.91,.3,.57,'#151823');
  oval(0,-.49,.087,.087,'#70737a');oval(0,-.49,.072,.072,'#090c12');
  box(-.64,-.88,1.28,.056,'#11151f');
  const wing=car.drs?.06:.17;
  box(-.62,-1.04,1.24,wing,paint);
  if(k>55&&!car.drs){
    c.font='italic 700 .104px sans-serif';c.textAlign='center';c.fillStyle='#fff';
    c.fillText(String(car.id),-.01,-.916,.94);
  }
  box(-.061,-.3,.122,.138,wet&&clock%1<.55?'#ff4735':'#76211e');
  c.restore();
}

export function drawNose(c:CanvasRenderingContext2D,w:number,h:number,d:PlayerCar){
  for(const side of [-1,1]){
    const k=Math.min(w*.18,h*.25),x=w/2+side*k*1.6,y=h*.71;
    const t=c.createLinearGradient(x-k*.3,0,x+k*.3,0);
    t.addColorStop(0,'#0b0f13');t.addColorStop(.5,'#3a3d40');t.addColorStop(1,'#12151b');
    c.save();c.translate(x,y);c.rotate(d.delta*.36);c.fillStyle=t;
    c.beginPath();c.roundRect(-.31*k,-.36*k,.62*k,.93*k,.1*k);c.fill();
    c.fillStyle=compounds[d.tyre]?.color||'#fff';c.fillRect(-side*.27*k,-.29*k,2,.78*k);c.restore();
  }
}
