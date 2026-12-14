import type {RaceCar,Classification} from './field.ts';
import type {GrandPrix} from './racing.ts';
import {element as $,type ShowDialog} from './dom.ts';
import {DRIVER,colors,formatTime} from './data.ts';
import {compounds,type Compound} from './setup.ts';
import {bestLap,interval,runningOrder,timedDistance} from './timing.ts';
import {icon} from './garage.ts';

interface TimingRow {
  car:RaceCar;
  distance:number;
  result?:Classification;
  best:number;
  last?:number;
  change:number;
  age:number;
  gap:string;
  interval:string;
  fastest:boolean;
}
type LapTime=number|null|undefined;

const code=(c:RaceCar)=>c.id===DRIVER.id?DRIVER.code:c.id;
const signed=(t:number)=>(t<0?'−':'+')+Math.abs(t).toFixed(3);
const pad=(n:number)=>String(n).padStart(2,'0');
const rubber=(tyre?:Compound)=>tyre&&Object.hasOwn(compounds,tyre)?
  '<i class="rubber" aria-label="'+tyre+'" title="'+tyre+'" style="--tyre:'+compounds[tyre].color+'">'+tyre[0]+'</i>':'—';

function gap(game:GrandPrix,row:TimingRow,ahead?:TimingRow){
  if(!ahead||game.state==='grid')return '—';
  const laps=row.result&&ahead.result?ahead.result.laps-row.result.laps:
    Math.floor((ahead.distance-row.distance)/game.track.length);
  if(laps>0)return '+'+laps+(laps===1?' lap':' laps');
  if(row.result&&ahead.result)return signed(row.result.time-ahead.result.time);
  if(row.car.finishTime!=null&&ahead.car.finishTime!=null)return signed(row.car.finishTime-ahead.car.finishTime);
  if(row.car.distance<0)return '—';
  const leader=ahead.car.finishTime==null?ahead.car:{...ahead.car,distance:ahead.distance};
  return signed(interval(row.car,leader,game.raceTime,game.track.length));
}

// Paused races show the running order. At the flag use the same lap
// counts, time penalties and finishing order as the championship.
export function timingRows(game:GrandPrix){
  const result=game.state==='finished'?game.classification():null;
  const order=result?result.map(r=>game.players.find(c=>c.id===r.id)!):
    game.players.slice().sort(runningOrder(game.track.length));
  const L=game.track.length;
  const rows:TimingRow[]=order.map((car,i)=>{
    const distance=timedDistance(car,L);
    return {car,distance,result:result?.[i],best:bestLap(car),last:car.lapTimes.at(-1),change:car.slot-i,
      gap:'',interval:'',fastest:false,age:Math.max(0,Math.floor((distance-(car.stintStart??0))/L))};
  });
  const best=Math.min(...rows.map(r=>r.best));
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    row.gap=i?gap(game,row,rows[0]):'Leader';
    row.interval=gap(game,row,rows[i-1]);
    row.fastest=Number.isFinite(best)&&row.best===best;
  }
  return rows;
}

function driverRow(row:TimingRow,i:number){
  const {car:c,best,last,fastest,change}=row;
  const you=c.id===DRIVER.id;
  const status=c.pit?'PIT':c.incident?'YELLOW':c.finishTime==null&&c.penalties?'+'+c.penalties+'s':'';
  const lastTone=c.lapInfo?.[c.lapTimes.length-1]?.cut?'deleted':last===best?fastest?'purple':'gain':'';
  return '<button id="order'+i+'" class="timing-row field-row'+(you?' own':'')+'" style="--team:'+colors[c.team]+'">'+
    '<b>'+pad(i+1)+'</b><span class="name"><strong>'+code(c)+'</strong><span>'+c.name+'</span></span>'+
    '<span class="places '+(change>0?'gain':change<0?'loss':'')+'">'+(change?(change>0?'▲ ':'▼ ')+Math.abs(change):'—')+'</span>'+
    '<span class="leader-gap">'+row.gap+'</span><span class="int-gap">'+row.interval+'</span>'+
    '<span class="stint">'+rubber(c.tyre)+row.age+'</span><span class="stops">'+c.stops+'</span>'+
    '<span class="last '+lastTone+'">'+formatTime(last)+'</span><span class="best '+(fastest?'purple':'')+'">'+formatTime(best)+'</span>'+
    '<span class="car-state">'+status+'</span>'+icon('right')+'</button>';
}

function lapRow(c:RaceCar,lap:number,base:number|null,fastest?:number){
  const current=lap===c.lapTimes.length;
  const info=current?{tyre:c.tyre,splits:c.lapSplits,pit:!!c.pit,cut:c.cutLap}:c.lapInfo?.[lap];
  const mark=info?.cut?'Cut':current?'Live':info?.pit?'Pit':lap===base?'Ref':'';
  const ref=base!=null&&base!==lap;
  const cell=(t:LapTime,previous:LapTime,type='',full=false)=>{
    const delta=ref&&previous!=null&&t!=null&&Number.isFinite(previous)&&Number.isFinite(t)?t-previous:null;
    const value=delta!=null?signed(delta):full?formatTime(t):t!=null&&Number.isFinite(t)?t.toFixed(3):'—';
    return '<span class="'+(delta!=null?delta<=0?'gain':'loss':type)+'">'+value+'</span>';
  };
  const t=c.lapTimes[lap],tone=info?.cut?'deleted':t===fastest?'purple':'';
  return '<button id="lap'+lap+'" class="timing-row lap-row" aria-pressed="'+(lap===base)+'"'+(current?' disabled':'')+'>'+
    '<b>'+pad(lap+1)+'</b><span>'+rubber(info?.tyre)+'</span><span class="lap-tag">'+mark+'</span>'+
    [0,1,2].map(i=>cell(info?.splits?.[i],base==null?null:c.lapInfo?.[base]?.splits?.[i])).join('')+
    cell(t,base==null?null:c.lapTimes[base],tone,true)+'</button>';
}

export function raceTiming(game:GrandPrix,show:ShowDialog,back:()=>void){
  const rows:TimingRow[]=timingRows(game),fast=rows.find(row=>row.fastest);
  const title=game.event.city+' · '+(game.state==='finished'?'Classification':game.state==='grid'?'Starting grid':
    'Lap '+Math.min(game.laps,game.player.completed+1)+' of '+game.laps);
  function order(selected=0){
    const note=fast?'<b class="purple">Fastest lap · '+code(fast.car)+' &nbsp; '+formatTime(fast.best)+'</b>':'';
    show(title,'Race timing',
      '<div class="timing-caption"><span>Select a driver for sector times and lap comparisons</span>'+note+'</div>'+
      '<div class="timing-row timing-label field-row"><span>Pos</span><span>Driver</span><span class="places">Grid ±</span>'+
      '<span class="leader-gap">Gap</span><span class="int-gap">Interval</span><span class="stint">Age</span><span class="stops">Stops</span>'+
      '<span class="last">Last lap</span><span class="best">Best lap</span></div>'+
      rows.map(driverRow).join(''),back,'timing-sheet');
    rows.forEach((_,i)=>$('order'+i).onclick=()=>history(i));
    if(selected)$('order'+selected).focus();
  }
  function history(i:number){
    const row=rows[i],c=row.car;
    const count=c.lapTimes.length+(c.finishTime==null?1:0);
    const info=['P'+(i+1),row.gap,c.tyre+' · '+row.age+(row.age===1?' lap':' laps'),c.stops+(c.stops===1?' stop':' stops')];
    const penalty=row.result?.penalty??c.penalties;
    if(penalty)info.push('+'+penalty+' s penalty');
    show(title,c.name,
      '<div class="timing-caption"><b>'+info.join(' &nbsp; · &nbsp; ')+'</b><button class="to-field" id="toField" data-first>'+
      icon('left')+'Race timing</button></div>'+
      '<div id="lapHeading" role="status"></div>'+
      '<div class="timing-row timing-label lap-row"><span>Lap</span><span>Set</span><span></span><span>S1</span><span>S2</span><span>S3</span><span>Lap time</span></div>'+
      '<div id="lapRows"></div>',()=>order(i),'timing-sheet lap-sheet');
    $('toField').onclick=()=>order(i);
    const select=(base:number|null,focus?:number)=>{
      $('lapHeading').textContent=base!=null?'Differences to lap '+(base+1)+' · Select again to clear':
        c.lapTimes.length?'Select a lap to compare sector times':'Waiting for the first lap';
      $('lapRows').innerHTML=Array.from({length:count},(_,n)=>lapRow(c,count-n-1,base,fast?.best)).join('');
      for(let lap=0;lap<c.lapTimes.length;lap++)$('lap'+lap).onclick=()=>select(base===lap?null:lap,lap);
      if(focus!=null)$('lap'+focus).focus({preventScroll:true});
    };
    select(null);
  }
  order();
}
