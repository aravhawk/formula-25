import type {RaceCar} from './field.ts';
import type {Circuit,DRSZone} from './circuit.ts';
import type {GrandPrix,StepField} from './racing.ts';
import {mod} from './data.ts';

// Detection loop stations in metres on the game's re-spaced circuits.
// Each entry corresponds to one observed activation zone, in track order.
// Repeated stations mean that a single detection serves multiple zones.
// See scripts/drs.md for the reference maps and estimation method.
const stations=[
  [4545,1915,1915,4545], [3190,5120], [5320], [665,2605,4805],
  [3550,4220,5580], [1820,3630,4905], [3765], [2785],
  [2779,4180], [985,2125,2125], [265,1325,3860], [870,3575],
  [785,6580], [4075,4075], [2395,3190], [5185,2735],
  [624,5020], [4500,675,2938,2938], [4870,2325], [3935,3935,2850],
  [440,3515], [390,3955], [4545], [1160,2750]
];

export function detectorLoops(track:Circuit,round:number){
  const groups=new Map<number,number[]>();
  for(let i=0;i<track.zones.length;i++){
    const gate=stations[round-1]?.[i]??mod(track.zones[i][0]-200,track.length);
    if(!groups.has(gate))groups.set(gate,[]);
    groups.get(gate)!.push(i);
  }
  return [...groups].map(([at,zones])=>({at,zones})).sort((a,b)=>a.at-b.at);
}

export function inZone(distance:number,zone:DRSZone,length:number){
  return mod(distance-zone[0],length)<zone[1]-zone[0];
}

// Fraction of actuator travel. Hydraulic opening takes a little longer
// than closing under load. Use this for both aero forces and the mesh.
export function moveFlap(car:Pick<RaceCar,'wingOpen'|'drs'>,dt:number){
  const position=car.wingOpen||0;
  return car.wingOpen=car.drs?Math.min(1,position+dt*7.5):Math.max(0,position-dt*11);
}

// Interpolate each transponder crossing within the physics step. Two
// cars arriving on the same tick still go through in the correct order.
export function detect(game:StepField,dt:number){
  const {detectors,length:L,zones}=game.track;
  if(!detectors?.length)return;
  let passes:{c:RaceCar;time:number;index:number;station:number}[]|undefined;
  for(const c of game.players){
    if(c.finishTime!=null)continue;
    if(c.distance<=c.oldDistance||c.distance<0){
      // Backing over a loop makes it the next detector again on rejoining.
      if(c.distance<c.oldDistance)c.nextLoop=undefined;
      continue;
    }
    if(c.nextLoop==null||c.loopIndex==null||c.nextLoop<=c.oldDistance){
      const lap=Math.floor(c.oldDistance/L),s=c.oldDistance-lap*L;
      let index=detectors.findIndex(p=>p.at>s);
      const wrap=index<0;
      if(wrap)index=0;
      c.loopIndex=index;c.nextLoop=detectors[index].at+(lap+Number(wrap))*L;
    }
    if(c.distance<c.nextLoop)continue;
    const index=c.loopIndex,station=c.nextLoop;
    const next=(index+1)%detectors.length;
    c.loopIndex=next;c.nextLoop=station-detectors[index].at+detectors[next].at+(next===0?L:0);
    const time=game.raceTime-dt*(c.distance-station)/(c.distance-c.oldDistance);
    (passes??=[]).push({c,time,index,station});
  }
  if(!passes)return;
  const log=game.drsLog??=[];
  for(const {c,time,index,station} of passes.sort((a,b)=>a.time-b.time)){
    const previous=log[index],sensor=detectors[index];
    const ok=!game.water&&!c.pit&&!c.reverse&&!c.incident&&previous&&previous.id!==c.id&&time-previous.time<=1;
    if(!c.pit&&!c.reverse&&!c.incident)log[index]={id:c.id,time};
    const grants=c.drsGrants??=[];
    for(const z of sensor.zones){
      const start=station+mod(zones[z][0]-sensor.at,L);
      grants[z]=ok&&start>=L-.001?start:-1;
    }
  }
}

export function allowed(game:GrandPrix,c:RaceCar,zone:number,fallback:boolean):boolean{
  if(zone<0||c.pit||c.reverse||c.incident||game.water||c.completed<1||c.finishTime!=null||game.zoneCaution?.[zone])return false;
  const grant=c.drsGrants?.[zone];
  // A saved race from before detection data was recorded can resume
  // between the loop and the start of the straight.
  if(grant==null)return fallback;
  return grant>=0&&c.distance>=grant-.001&&c.distance-grant<game.track.zones[zone][1]-game.track.zones[zone][0];
}

export function updateWing(game:GrandPrix){
  const d=game.player,{length,zones}=game.track;
  let index=-1;
  if(!game.water&&!d.pit&&!d.reverse&&!d.incident&&game.flag!=='yellow'){
    for(let i=0;i<zones.length;i++){
      if(inZone(d.distance,zones[i],length)){index=i;break;}
    }
  }
  const zone=zones[index];
  // Latch the estimate only on entry for checkpoints missing a reading.
  if(!zone||game.zoneCaution?.[index])game.drsReady=false;
  else if(game.qualifying)game.drsReady=true;
  else if(zone!==game.drsZone||d.drsGrants?.[index]!=null)game.drsReady=allowed(game,d,index,(game.intervalAhead??Infinity)<=1);
  game.drsZone=zone;
}

export function wingCountdown(game:GrandPrix){
  const d=game.player;
  if(game.drsReady||game.water||d.pit||d.reverse||game.flag==='yellow'||d.incident)return 0;
  let nearest=Infinity;
  for(let i=0;i<game.track.zones.length;i++){
    const start=game.qualifying?game.track.zones[i][0]:d.drsGrants?.[i];
    if(start==null||start<0||game.zoneCaution?.[i])continue;
    const gap=game.qualifying?mod(start-d.distance,game.track.length):start-d.distance;
    if(gap>0&&gap<nearest)nearest=gap;
  }
  return nearest<=250?Math.ceil(nearest/10)*10:0;
}
