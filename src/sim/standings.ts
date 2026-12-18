import type {RaceCar,Classification} from './field.ts';
import type {GrandPrix} from './racing.ts';
import {bestLap,interval,runningOrder,timedDistance} from './timing.ts';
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
const signed=(t:number)=>(t<0?'−':'+')+Math.abs(t).toFixed(3);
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
