import type {PlayerCar} from './field.ts';
import type {GrandPrix} from './racing.ts';
import type {DriverView} from './driver-view.ts';
import {surfaceY,type RoadSample} from './circuit.ts';
import {mod} from './data.ts';
import {drawCar,drawNose,type Projection,type PaintedCar} from './lite-car.ts';
import {ghostPose} from './time-trial.ts';
import {liteScenery} from './lite-scenery.ts';
import {hasKerb,gravelRounds,shelter} from './surface.ts';
import {PIT_LINE,PIT_EXIT,exitStripe} from './pit-lane.ts';
import {distanceBoards,guideSpeed,lineColour} from './race-guide.ts';
export class WorldLite{
  readonly backend='Canvas';
  game:GrandPrix;
  canvas:HTMLCanvasElement;
  ctx:CanvasRenderingContext2D;
  scenery:ReturnType<typeof liteScenery>;
  boards:{at:number;side:number;metres:number|'DRS'}[];
  constructor(root:HTMLElement,game:GrandPrix){
    this.game=game;this.canvas=document.createElement('canvas');
    root.replaceChildren(this.canvas);this.ctx=this.canvas.getContext('2d')!;
    this.scenery=liteScenery(game.event);
    this.boards=[...distanceBoards(game.track),...game.track.zones.map(([at])=>({at,side:-1,metres:'DRS' as const}))];
  }
  resize(w:number,h:number){const r=Math.min(1.3,devicePixelRatio||1);this.canvas.width=w*r;this.canvas.height=h*r;this.canvas.style.width=w+'px';this.canvas.style.height=h+'px';}
  dispose(){this.canvas.remove();}
  render(d:PlayerCar,eye:DriverView,line:boolean){
    const c=this.ctx,w=this.canvas.width,h=this.canvas.height,track=this.game.track,e=track.event;
    const {water,clock,rain=water,dryLine=0}=this.game;
    const night=e.light==='night',desert=e.land==='desert'||e.land==='dunes',urban=track.urban;
    const focal=h*.5/Math.tan((eye.fov+(w<h?10:0))*Math.PI/360),co=Math.cos(eye.yaw),si=Math.sin(eye.yaw);
    const horizon=h*.5+eye.pitch*focal;
    // All strips in a slice share two road frames.
    const project=(frame:RoadSample,o:number,y=0)=>{
      const dx=frame.x+frame.nx*o-eye.x,dz=frame.z+frame.nz*o-eye.z,alt=surfaceY(frame,o)+y;
      const depth=dx*si-dz*co;if(depth<.12)return null;
      return {x:w/2+(dx*co+dz*si)*focal/depth,y:horizon-(alt-eye.y)*focal/depth,k:focal/depth};};
    const poly=(points:(Projection|null)[],color:string)=>{if(!points.every(p=>p!==null))return;c.fillStyle=color;c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();c.fill();};
    const sky=c.createLinearGradient(0,0,0,h*.59);sky.addColorStop(0,night?'#040a1b':water&&dryLine<.5?'#3c4756':e.light==='dusk'?'#525781':'#5178a5');sky.addColorStop(1,night?'#374259':water&&dryLine<.5?'#b5c0c8':e.light==='dusk'?'#dfad8a':'#d6e2e2');
    c.fillStyle=sky;c.fillRect(0,0,w,h);
    this.scenery.sky(c,w,h,horizon,eye.yaw,water,dryLine);
    c.fillStyle=night?'#30353e':desert?'#bfa888':urban?'#797d7c':'#596735';c.fillRect(0,horizon,w,h);
    const road=track.at(d.distance);
    const dir=Math.cos(eye.yaw-road.yaw)>=0?1:-1;
    const near=d.distance+(eye.x-road.x)*road.nz-(eye.z-road.z)*road.nx;
    const first=Math.floor(dir*near/5)*5;
    const rivals:{r:PaintedCar;gap:number}[]=this.game.ai.map(r=>({r,gap:mod(dir*((r.renderDistance??r.distance)-near),track.length)})).filter(o=>o.gap<490).sort((a,b)=>b.gap-a.gap);
    const ghost=ghostPose(this.game.ghost,this.game.raceTime,track.length);
    if(ghost&&Math.abs(ghost.distance-d.distance)>2.6&&dir*(ghost.distance-near)>0){
      rivals.push({r:ghost,gap:dir*(ghost.distance-near)});rivals.sort((a,b)=>b.gap-a.gap);
    }
    const boards=dir<0?[]:this.boards.map(b=>({...b,gap:mod(b.at-near,track.length)}))
      .filter(b=>b.gap<310).sort((a,b)=>b.gap-a.gap);
    let ri=0,bi=0,far;
    for(let i=97;i>=0;i--){
      const a=dir*Math.max(dir*near+.70,first+5*i),b=dir*(first+5*(i+1)),shoulder=track.width;
      if(dir*(b-a)<=0)continue;
      const f=track.at(a),end=far??track.at(b);
      far=f;
      const strip=(l:number,r:number,y:number,fill:string)=>poly([project(f,l,y),project(f,r,y),project(end,r,y),project(end,l,y)],fill);
      const segment=Math.floor(a/5),station=mod(a,track.length),covered=shelter(track,a)>0;
      strip(-shoulder,shoulder,0,night?(segment%2?'#292e37':'#2b3039'):(segment%2?'#454a50':'#474c51'));
      const asphalt=this.scenery.asphalt;
      if(asphalt?.naturalWidth&&i<19){
        const l=project(f,-shoulder),r=project(f,shoulder),u=project(end,-shoulder),v=project(end,shoulder);
        if(l&&r&&u&&v){
          const x=Math.min(l.x,r.x,u.x,v.x),y=Math.min(l.y,r.y,u.y,v.y);
          c.save();c.beginPath();c.moveTo(l.x,l.y);c.lineTo(r.x,r.y);c.lineTo(v.x,v.y);c.lineTo(u.x,u.y);
          c.closePath();c.clip();c.globalAlpha=.41;
          c.drawImage(asphalt,x,y,Math.max(l.x,r.x,u.x,v.x)-x,Math.max(l.y,r.y,u.y,v.y)-y);c.restore();
        }
      }
      if(covered)strip(-shoulder,shoulder,.001,segment%3?'#0b101a64':'#15141943');
      else if(water){
        c.globalAlpha=1-dryLine;
        strip(-shoulder,shoulder,.001,night?'#50668244':'#89a2bc55');
        strip(-shoulder*.25,shoulder*.25,.001,'#ccdef112');
        if(night&&segment%9<4)strip(shoulder*.5,shoulder*.83,.002,'#ffedcd21');
        c.globalAlpha=1;
      }
      if(mod(dir*b,track.length)<5){
        const gate=b-dir*mod(dir*b,track.length),start=track.at(gate),finish=track.at(gate+.53);
        for(let j=0;j<24;j++){
          const left=shoulder*(j/12-1),right=left+shoulder/12;
          poly([project(start,left),project(start,right),project(finish,right),project(finish,left)],j%2?'#141922':'#eceee7');
        }
      }
      for(const side of [-1,1]){
        // Rubber follows the driving line, with a lighter band between the wheels.
        const tyre=f.line+side*.82;
        strip(tyre-.32,tyre+.32,.003,'#090d181c');
        const pit=f.pitApron&&side>0;
        if(!pit||station<61||station>PIT_EXIT)strip(side*(shoulder-.14),side*shoulder,.014,'#f3f1e7');
        const rail=side*(side>0?f.rightWall:f.leftWall),endRail=side*(side>0?end.rightWall:end.leftWall);
        if(pit){
          strip(shoulder,rail,0,night?'#33394a':'#50555d');
          if(station<PIT_EXIT){
            const from=exitStripe(track,station),to=exitStripe(track,station+b-a);
            poly([project(f,from),project(f,from+.15),project(end,to+.15),project(end,to)],'#f3f1e7');
          }else if(station>track.length-PIT_LINE)strip(shoulder+.22,shoulder+.37,.02,'#f3f1e7');
          if(mod(dir*(b-PIT_EXIT),track.length)<5){
            const near=track.at(PIT_EXIT),far=track.at(PIT_EXIT+.36),left=exitStripe(track,PIT_EXIT);
            poly([project(near,left),project(near,shoulder),project(far,shoulder),project(far,left)],'#f3f1e7');
          }
          strip(shoulder+6.15,shoulder+6.29,.02,'#f4c546');
          if(mod(dir*(b+PIT_LINE),track.length)<5){
            const start=track.at(-PIT_LINE),stop=track.at(-PIT_LINE+.36);
            poly([project(start,shoulder+.25),project(start,shoulder+6.6),project(stop,shoulder+6.6),project(stop,shoulder+.25)],'#f3f1e7');
          }
        }
        else if(!urban&&Math.abs(rail)>track.barrier+1.1)
          strip(side*(shoulder+1.65),rail,0,gravelRounds.has(e.round)?'#907559':'#777d80');
        if(!pit&&hasKerb(f.curvature,side))strip(side*shoulder,side*(shoulder+.65),.033,segment%2?'#e2ded5':'#b23a3d');
        if(station<95||station>track.length-228){
          this.scenery.facade(c,project(f,rail+side*6),project(end,endRail+side*6),side===1,side*dir*segment);
        }else if(segment%4===0){
          const seed=Math.abs(Math.sin(segment*43.213+side)),o=endRail+side*(9+seed*25);
          const p=project(end,o);if(p){
            if(urban||desert)this.scenery.building(c,p,seed,segment/4);
            else this.scenery.tree(c,p,seed,segment/4);
          }
        }
        const wall=(bottom:number,top:number,ink:string)=>poly([project(f,rail,bottom),project(end,endRail,bottom),project(end,endRail,top),project(f,rail,top)],ink);
        if(covered&&(side>0||segment%4===0)){
          wall(.82,5.54,segment%2?'#777972':'#686d69');
          wall(1.28,1.65,'#b43a2a');wall(4.55,5.54,'#424549');
        }
        wall(0,.82,night?'#555968':urban||pit?'#a4abaf':'#656b71');
        wall(.72,.82,night?'#838a91':'#c3c7c4');
        if(!urban&&!pit){wall(.31,.39,'#45484d');wall(.51,.57,'#a7a9a9');}
        if(!pit&&mod(segment,35)<14)wall(.07,.75,night?'#2e3867':'#194f43');
        if(night&&segment%8===0){
          const post=project(end,endRail+side*.4,9.5);
          if(post){const k=post.k;c.fillStyle='#848997';c.fillRect(post.x,post.y,.12*k,8.8*k);
            c.fillStyle='#fff7df';c.fillRect(post.x-.68*k,post.y,1.36*k,.22*k);}
        }
      }
      if(covered){
        strip(-6.1,6.1,5.53,segment%2?'#353940':'#42454a');
        for(const x of [-4.36,0,4.36])strip(x-.11,x+.11,5.49,segment%5?'#fff8da':'#918b7b');
      }
      if(i>15&&i%3===0)strip(-shoulder,shoulder,.025,'rgba(186,198,215,'+(i*.0012)+')');
      if(line&&segment%2===0){
        const colour=lineColour(guideSpeed(this.game,a)-d.speed);
        poly([project(f,f.line-.17,.05),project(f,f.line+.17,.05),
          project(end,end.line+.17,.05),project(end,end.line-.17,.05)],colour);
      }
      while(bi<boards.length&&boards[bi].gap>=a-near){
        const {at,side,metres}=boards[bi++],frame=track.at(at);
        const p=project(frame,side*(track.wallAt(at,side)+.8),1.75);
        if(!p||p.k<2)continue;
        const width=metres==='DRS'?2.7:1.7;
        c.fillStyle='#70767c';c.fillRect(p.x-.05*p.k,p.y,.1*p.k,1.1*p.k);
        c.fillStyle='#faf9e9';c.fillRect(p.x-.5*width*p.k,p.y-.55*p.k,width*p.k,1.1*p.k);
        c.fillStyle='#111722';c.textAlign='center';c.font='800 '+(.83*p.k)+'px Saira,sans-serif';
        c.fillText(String(metres),p.x,p.y+.29*p.k,width*p.k*.9);
      }
      while(ri<rivals.length&&rivals[ri].gap>=dir*(a-near)){
        const {r,gap}=rivals[ri++];const p=project(track.at(near+dir*gap),r.renderOffset??r.offset,.05);if(!p)continue;
        drawCar(c,p,r,water,clock,r===ghost,dir<0);
      }
    }
    drawNose(c,w,h,d);
    const cover=shelter(track,d.distance);
    if(rain&&!cover){
      c.strokeStyle=night?'#d4e5ff4b':'#e3edff73';c.lineWidth=Math.max(1,w/1450);c.beginPath();
      for(let i=0;i<270*rain;i++){
        const x=mod(i*173.21+clock*14,w),y=mod(i*71.57+clock*(550+i%6*47),h);
        c.moveTo(x,y);c.lineTo(x+1+(x-w/2)*d.speed*.00032,y+7+(y-h/2)*d.speed*.00033);
      }
      c.stroke();
    }
    return night?.49:1-.61*cover;
  }
}
