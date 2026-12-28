import type {PlayerCar} from './field.ts';
import type {GrandPrix} from './racing.ts';
import type {Splits} from './field.ts';
import {compounds,conditions,wings} from './setup.ts';
import {strategyNote} from './weather.ts';
import {pitAdvice,stopsRequired,STOP_PENALTY} from './strategy.ts';
import {DRIVER,formatTime,type QualifyingTimes} from './data.ts';
import {signedTime} from './hud.ts';
import {bestLap,runningOrder} from './timing.ts';

// The real qualifying result is independent of the simulated field and
// of the practice telemetry used to build two of the circuits.
export function maxComparison(times:QualifyingTimes|undefined,lap?:number,label='Your lap'){
  const max=times?.[DRIVER.code];
  if(!max||!Number.isFinite(max))return '';
  const valid=lap!=null&&Number.isFinite(lap)&&lap>0;
  const delta=valid?(Math.round(lap*1000)-Math.round(max*1000))/1000:0;
  return '<p class="max-comparison">Max Verstappen · 2025 qualifying <b>'+formatTime(max)+'</b>'+
    (valid?'<span>'+label+' <b class="'+(delta<=0?'gain':'loss')+'">'+(delta===0?'Equal':signedTime(delta)+' s')+'</b></span>':'')+'</p>';
}

function penalties(game:GrandPrix){
  const jump=game.launch?.jumped?5:0,limits=game.player.penalties-jump;
  return [jump?'Jump start +5 s':'',limits>0?'Track limits +'+limits+' s':''].filter(Boolean);
}

export function finishExplanation(game:GrandPrix,position:number){
  const d=game.player,order=game.players.slice().sort(runningOrder(game.track.length));
  const crossed=order.indexOf(d)+1,reasons=penalties(game);
  if(stopsRequired(game,d)){
    const rule=game.event.round===8&&d.stops<2?'Missed mandatory stop':'Missing compound change';
    reasons.push(rule+' +'+STOP_PENALTY+' s');
  }
  if(crossed!==position&&!reasons.length)reasons.push('Rival penalties');
  if(!reasons.length)return '';
  return '<p class="sheet-text">P'+crossed+' at the line · '+reasons.join(' · ')+' · Classified P'+position+'</p>';
}

const stat=(key:string,value:string)=>'<div><dt>'+key+'</dt><dd>'+value+'</dd></div>';
const sector=(value:number|null,i:number,delta:Splits)=>{
  const diff=delta?.[i];
  return '<div><dt>Sector '+(i+1)+'</dt><dd>'+(value!=null&&Number.isFinite(value)?value.toFixed(3):'—')+'</dd>'+
    (diff!=null&&Number.isFinite(diff)?'<small class="'+(diff<=0?'gain':'loss')+'">'+signedTime(diff)+'</small>':'')+'</div>';
};
export function sectorTimes(game:GrandPrix){
  return '<dl class="split-row">'+game.splits.map((val,i)=>sector(val,i,game.sectorDelta)).join('')+'</dl>';
}

const wheels=['Front left','Front right','Rear left','Rear right'];
function corner(d:PlayerCar,i:number){
  const tyres=d.tyres,temp=Math.round(tyres.temp[i]),brake=Math.round(tyres.disc[i]),life=Math.round(100-tyres.wear[i]*100);
  const diff=temp-compounds[d.tyre].peak,color=diff>17?'#ff776c':diff<-17?'#7ecbff':'#64e6a8';
  return '<div class="corner" style="--thermal:'+color+'"><div><span>'+wheels[i]+'</span><b>'+temp+' °C</b></div>'+
    '<div class="wear"><i style="width:'+life+'%"></i></div><div><span>'+life+'% life</span><span>Disc '+brake+' °C</span></div>'+
    (tyres.flat[i]>.08?'<small>Flat spot</small>':'')+'</div>';
}
export function report(game:GrandPrix){
  const d=game.player,air=conditions[game.setup.weather],advice=pitAdvice(game);
  const required=stopsRequired(game,d);
  const rule=required&&game.event.round===8&&d.stops<2?(required===1?'One stop remaining':'Two stops remaining'):
    required?'Fit a different compound before the flag':'';
  return '<section class="engineer"><div class="summary"><h3>Car status</h3><span>'+air.label+' · '+Math.round(d.trackTemp)+' °C track</span></div>'+
    '<dl class="stats">'+stat('Fuel',d.fuel.toFixed(1)+' kg')+stat('Front wing',Math.round(100-100*d.damage)+'%')+
    stat('Battery',Math.round(d.energy*100)+'%')+stat('Aero',wings[d.wing].label)+'</dl>'+
    '<div class="summary"><h3>Tyres</h3><span style="color:'+compounds[d.tyre].color+'">'+d.tyre+' · '+d.stops+' stop'+(d.stops===1?'':'s')+'</span></div>'+
    '<div class="corners">'+wheels.map((_,i)=>corner(d,i)).join('')+'</div>'+
    (game.drying?'<p class="strategy">'+strategyNote(game)+'</p>':'')+
    (advice?'<p class="strategy">'+advice+'</p>':'')+
    (game.warnings?'<p class="strategy">Track limits · '+game.warnings+' infringement'+(game.warnings===1?'':'s')+'</p>':'')+
    (d.penalties?'<p class="strategy">'+penalties(game).join(' · ')+'</p>':'')+
    (rule?'<p class="strategy">'+rule+' · +'+STOP_PENALTY+' s if unmet</p>':'')+
    '<div class="summary"><h3>Timing</h3><span>'+(game.targetTime?'P1 target '+formatTime(game.targetTime):
      game.trial&&game.ghost?'Personal best '+formatTime(game.ghost.time):
      d.lapTimes.length?'Best lap '+formatTime(bestLap(d)):'Elapsed '+formatTime(game.raceTime))+'</span></div>'+
    sectorTimes(game)+'</section>';
}
