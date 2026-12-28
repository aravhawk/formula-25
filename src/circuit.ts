import {clamp,colors,type Team,type RaceEvent} from './data.ts';

export type Point3=[x:number,y:number,z:number];
export type Bounds=[x0:number,z0:number,x1:number,z1:number];
export type DRSZone=[start:number,end:number];
export interface Detector { at:number; zones:number[] }
type Section=[distance:number,name:string];
type Rails=Record<'left'|'right',{x:number;z:number}[]>;
type MapLayer={layer:HTMLCanvasElement;tint:string;drs:boolean};
type MapCar={distance:number;team:Team;pit?:unknown};

export interface CircuitData {
  points:Point3[];
  length:number;
  step:number;
  sectors:number[];
  sections?:Section[];
  zones:DRSZone[];
  line:number[];
  speed:number[];
  elapsedMs?:number[];
  terrain:{bounds:Bounds;columns:number;rows:number;heights:number[]};
}

// The constructor computes the road geometry. setupCircuit then fits barriers,
// pit access and detection loops to the venue before the first simulation step.
export interface Station {
  line:number;
  yaw:number;
  grade:number;
  section:string;
  bank:number;
  curvature:number;
  pitApron:boolean;
  leftWall:number;
  rightWall:number;
  clearance:number;
}
export interface RoadSample extends Omit<Station,'clearance'> {
  x:number; y:number; z:number;
  nx:number; nz:number;
}

const wrap = (n:number,len:number) => ((n % len) + len) % len;
const angleDiff = (x:number) => Math.atan2(Math.sin(x),Math.cos(x));

// Space the stations evenly around the closed lap so road speed stays constant across the timing line.
function evenLoop(points:Point3[],length:number){
  const n=points.length,along=[0];
  for(let i=0;i<n;i++){const a=points[i],b=points[(i+1)%n];along.push(along[i]+Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]));}
  const out:Point3[]=[],samples:{j:number;t:number}[]=[];let j=0;
  for(let k=0;k<n;k++){
    const target=k*along[n]/n;
    while(along[j+1]<target)j++;
    const a=points[j],b=points[(j+1)%n],t=(target-along[j])/Math.max(1e-9,along[j+1]-along[j]);
    samples.push({j,t});
    out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]);
  }
  const sample=(values:number[])=>values&&samples.map(({j,t})=>values[j]+((values[j+1]??values[0])-values[j])*t);
  // Keep the lap number of gates in a DRS zone that crosses the finish.
  const station=(distance:number)=>{
    const lap=Math.floor(distance/length),index=wrap(distance,length)*n/length;
    const i=Math.min(n-1,Math.floor(index));
    return length*(lap+(along[i]+(along[i+1]-along[i])*(index-i))/along[n]);
  };
  return {points:out,sample,station,spacing:along[n]/n};
}

// Where the lap crosses itself the survey gives the upper road the height of the cutting below it.
// Carry the higher road straight across as a bridge deck.
function spanCrossings(points:Point3[],step:number,spacing:number){
  const n=points.length,apart=Math.ceil(120/step),reach=Math.ceil(64/step);
  for(let i=0;i<n;i++)for(let j=i+apart,skip=1;j<n&&n-j+i>=apart;j+=skip){
    const a=points[i],b=points[(i+1)%n],c=points[j],e=points[(j+1)%n];
    // Each sample can close the horizontal gap by at most one measured
    // arc length. Skip only stations that cannot reach the search box.
    const gap=Math.max(Math.abs(a[0]-c[0]),Math.abs(a[2]-c[2]))-2*step;
    skip=Math.max(1,Math.floor(gap/spacing));
    if(gap>0)continue;
    const rx=b[0]-a[0],rz=b[2]-a[2],sx=e[0]-c[0],sz=e[2]-c[2],den=rx*sz-rz*sx;
    if(Math.abs(den)<1e-9)continue;
    const t=((c[0]-a[0])*sz-(c[2]-a[2])*sx)/den,u=((c[0]-a[0])*rz-(c[2]-a[2])*rx)/den;
    if(t<0||t>=1||u<0||u>=1)continue;
    const level=(k:number)=>(points[(k-reach+n)%n][1]+points[(k+reach)%n][1])/2;
    const deck=level(i)>level(j)?i:j,from=points[(deck-reach+n)%n][1],to=points[(deck+reach)%n][1];
    for(let k=-reach;k<=reach;k++){
      const p=points[(deck+k+n)%n];p[1]=Math.max(p[1],from+(to-from)*(k+reach)/(2*reach));
    }
  }
  return points;
}

export const surfaceY=(f:Pick<RoadSample,'y'|'bank'>,offset:number)=>f.y-f.bank*clamp(offset,-8,8);

// The recorded line carries about a metre of GPS jitter. Average it over roughly 20 m so cars do not weave down a straight.
function smoothLine(line:number[]){
  if(!line)return line;
  let out=line;
  for(let pass=0;pass<3;pass++){const n=out.length,src=out;out=src.map((v,i)=>(src[(i+n-2)%n]+src[(i+n-1)%n]+v+src[(i+1)%n]+src[(i+2)%n])/5);}
  return out;
}
export class Circuit {
  line:number[];
  telemetrySpeed:number[];
  terrain:CircuitData["terrain"];
  referenceMs:number[]|null;
  points:Point3[];
  step:number;
  length:number;
  frames:Station[];
  sectors:number[];
  zones:DRSZone[];
  sections:Section[];
  bounds:Bounds;
  mapCache:WeakMap<HTMLCanvasElement,MapLayer>;
  declare width:number;
  declare barrier:number;
  declare urban:boolean;
  declare event:RaceEvent;
  declare detectors:Detector[];
  declare rails:Rails;
  constructor(data:CircuitData) {
    const loop=evenLoop(data.points,data.length);
    this.line=smoothLine(loop.sample(data.line));this.telemetrySpeed=loop.sample(data.speed);this.terrain=data.terrain;
    this.referenceMs=data.elapsedMs?[...loop.sample(data.elapsedMs),data.elapsedMs.at(-1)!]:null;
    this.points=spanCrossings(loop.points,data.step,loop.spacing); this.step=data.step; this.length=data.length;
    const count=this.points.length;
    this.frames=this.points.map((_,i)=>{
      const prev=this.points[wrap(i-1,count)],next=this.points[wrap(i+1,count)];
      const dx=next[0]-prev[0],dz=next[2]-prev[2], horizontal=Math.hypot(dx,dz);
      return {line:this.line?.[i]||0,yaw:Math.atan2(dx,-dz),grade:(next[1]-prev[1])/horizontal} as Station;
    });
    this.sectors=data.sectors.map(loop.station);
    this.zones=data.zones.map(zone=>zone.map(loop.station) as DRSZone);
    const sections:Section[]=data.sections||[[0,'Sector 1'],[data.sectors[0],'Sector 2'],[data.sectors[1],'Sector 3']];
    this.sections=sections.map(([s,name])=>[loop.station(s),name]);
    let section=0;
    this.frames.forEach((f,i)=>{
      if(section+1<this.sections.length && i*this.step>=this.sections[section+1][0])section++;
      f.section=this.sections[section][1];
      f.curvature=angleDiff(this.frames[wrap(i+2,count)].yaw-this.frames[wrap(i-2,count)].yaw)/(4*this.step);
    });
    // Ordinary corners carry a few percent of camber, eased in over the corner entry.
    // Venues with real banking add it in setupCircuit.
    let camber=this.frames.map(f=>clamp(f.curvature*1.6,-.045,.045));
    for(let pass=0;pass<2;pass++)camber=camber.map((_,i)=>{let sum=0;for(let k=-3;k<=3;k++)sum+=camber[wrap(i+k,count)];return sum/7;});
    this.frames.forEach((f,i)=>{f.bank=camber[i];});
    const xs=this.points.map(p=>p[0]), zs=this.points.map(p=>p[2]);
    this.bounds=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
    this.mapCache=new WeakMap();
  }
  at(distance:number):RoadSample {
    const n=wrap(distance,this.length)/this.step,i=Math.floor(n),t=n-i,j=(i+1)%this.points.length;
    const a=this.points[i],b=this.points[j],f=this.frames[i],g=this.frames[j];
    const lerp=(v:number,w:number)=>v+(w-v)*t;
    const yaw=f.yaw+angleDiff(g.yaw-f.yaw)*t, curvature=lerp(f.curvature,g.curvature);
    return {x:lerp(a[0],b[0]),y:lerp(a[1],b[1]),z:lerp(a[2],b[2]), yaw, nx:Math.cos(yaw),nz:Math.sin(yaw),
      pitApron:f.pitApron,leftWall:lerp(f.leftWall,g.leftWall),rightWall:lerp(f.rightWall,g.rightWall),curvature,line:lerp(f.line,g.line),grade:lerp(f.grade,g.grade),bank:lerp(f.bank,g.bank),section:f.section};
  }
  referenceTime(distance:number){
    if(!this.referenceMs)return null;
    const n=this.points.length,pos=clamp(distance/this.step,0,n),i=Math.min(n-1,Math.floor(pos));
    return (this.referenceMs[i]+(this.referenceMs[i+1]-this.referenceMs[i])*(pos-i))*.001;
  }
  curvatureAt(distance:number){
    const p=wrap(distance,this.length)/this.step,i=Math.floor(p)%this.frames.length;
    const k=this.frames[i].curvature;
    return k+(this.frames[(i+1)%this.frames.length].curvature-k)*(p-Math.floor(p));
  }
  wallAt(distance:number,side:number){
    const n=wrap(distance,this.length)/this.step,i=Math.floor(n)%this.frames.length,t=n-Math.floor(n);
    const key=side<0?'leftWall':'rightWall',a=this.frames[i][key],b=this.frames[(i+1)%this.frames.length][key];
    return a+(b-a)*t;
  }
  position(distance:number,offset=0,height=0):Point3 {
    const f=this.at(distance);
    return [f.x+f.nx*offset, surfaceY(f,offset)+height, f.z+f.nz*offset];
  }
  drawMap(canvas:HTMLCanvasElement,distance:number|null=null,color='#d6ff38',rivals:MapCar[]=[],drs=false) {
    const ctx=canvas.getContext('2d')!,[x0,z0,x1,z1]=this.bounds;
    // Keep strokes, markers and the cached outline in the same logical units.
    const w=320,h=198,pad=13,scale=Math.min((w-pad*2)/(x1-x0),(h-pad*2)/(z1-z0));
    const x=(p:number)=>(p-x0)*scale+(w-(x1-x0)*scale)/2,z=(p:number)=>(p-z0)*scale+(h-(z1-z0)*scale)/2;
    const tint=distance===null?color:'#f2f3e4';
    let cache=this.mapCache.get(canvas);
    if(!cache||cache.tint!==tint||cache.drs!==drs||cache.layer.width!==canvas.width||cache.layer.height!==canvas.height){
      const layer=document.createElement('canvas');layer.width=canvas.width;layer.height=canvas.height;
      const line=layer.getContext('2d')!;
      line.scale(canvas.width/w,canvas.height/h);
      line.lineJoin='round';line.lineCap='round';line.beginPath();
      for(let i=0;i<this.points.length;i+=4){
        const p=this.points[i];
        if(i===0)line.moveTo(x(p[0]),z(p[2]));else line.lineTo(x(p[0]),z(p[2]));
      }
      line.closePath();line.strokeStyle='#020713d9';line.lineWidth=9;line.stroke();
      line.strokeStyle=tint;line.lineWidth=Math.max(3,w/77);line.stroke();
      if(distance!==null){
        if(drs)for(const [from,to] of this.zones){
          line.beginPath();
          for(let s=from;s<=from+wrap(to-from,this.length);s+=this.step*3){
            const f=this.at(s);line.lineTo(x(f.x),z(f.z));
          }
          line.strokeStyle='#50dbbe';line.lineWidth=5;line.stroke();
        }
        for(const s of [0,...this.sectors]){
          const f=this.at(s);
          line.save();line.translate(x(f.x),z(f.z));line.rotate(f.yaw);
          if(s){
            line.fillStyle='#172231';line.fillRect(-8,-3,16,6);
            line.fillStyle='#ffd568';line.fillRect(-7,-2,14,4);
          }else for(let i=0;i<4;i++)for(let j=0;j<2;j++){
            line.fillStyle=(i+j)%2?'#080c16':'#ffffff';line.fillRect(i*5-10,j*5-5,5,5);
          }
          line.restore();
        }
      }
      cache={layer,tint,drs};this.mapCache.set(canvas,cache);
    }
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    ctx.clearRect(0,0,w,h);ctx.drawImage(cache.layer,0,0,w,h);
    ctx.strokeStyle='#101723';ctx.lineWidth=1.8;
    for(const car of rivals){
      const p=this.points[Math.floor(wrap(car.distance,this.length)/this.step)%this.points.length];
      ctx.fillStyle=car.pit?'#e5edf5':colors[car.team]||'#91baff';
      ctx.beginPath();ctx.arc(x(p[0]),z(p[2]),4.8,0,Math.PI*2);ctx.fill();ctx.stroke();
    }
    if(distance!==null){
      const f=this.at(distance);
      ctx.save();ctx.translate(x(f.x),z(f.z));ctx.rotate(f.yaw);
      ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7.2,7);ctx.lineTo(0,4.6);ctx.lineTo(-7.2,7);ctx.closePath();
      ctx.lineWidth=6;ctx.stroke();ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();
      ctx.fillStyle=color;ctx.fill();ctx.restore();
    }
  }
}
