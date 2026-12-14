import type {GrandPrix} from './racing.ts';
import type {Drive} from './physics.ts';
import {mod} from './data.ts';
import {surfaceY,type RoadSample} from './circuit.ts';
import {drawCar,type Projection} from './lite-car.ts';
import {shelter} from './surface.ts';

// For Canvas and Performance graphics, use the same road cross sections
// and opponent positions as the main view, projected back from each mirror.
export function updateMirrors(game:GrandPrix,d:Drive,checking?:boolean){
  const t=game.track,f=t.at(d.distance),yaw=f.yaw+d.heading,co=Math.cos(yaw),si=Math.sin(yaw);
  const direction=Math.cos(d.heading)>=0?-1:1,night=t.event.light==='night',wet=game.water>.1;
  const tunnel=shelter(t,d.distance)>.3,city=t.urban;
  const pitch=-f.grade*Math.cos(d.heading)+f.bank*Math.sin(d.heading);
  const road=[];
  for(let i=23;i>=0;i--)road.push(t.at(d.distance+direction*(.45+5*i)));
  const cars=game.ai.map(r=>({r,gap:mod(direction*((r.renderDistance??r.distance)-d.distance),t.length)}))
    .filter(v=>v.gap<115).sort((a,b)=>b.gap-a.gap);
  const [x,y,z]=t.position(d.distance,d.offset,.85);
  for(const canvas of document.querySelectorAll<HTMLCanvasElement>('.mirror')){
    if(!checking&&canvas.classList.contains('magnified'))continue;
    // The tiny bitmap includes hundreds of path segments. Keep the
    // raster on the CPU instead of queuing each one on software WebGL.
    const c=canvas.getContext('2d',{alpha:false,willReadFrequently:true})!;
    const side=canvas.classList.contains('right')?1:-1,w=canvas.width,h=canvas.height;
    const eyeX=x+side*.8*co,eyeZ=z+side*.8*si,focal=w*1.04,horizon=h*.42;
    const proj=(frame:RoadSample,o:number,height=0)=>{
      const dx=frame.x+frame.nx*o-eyeX,dz=frame.z+frame.nz*o-eyeZ,depth=dz*co-dx*si;
      if(depth<=.25)return null;
      const k=focal/depth;
      return {x:w*(.5-side*.31)+(dx*co+dz*si)*k,y:horizon+pitch*focal-(surfaceY(frame,o)+height-y)*k,k};
    };
    const fill=(a:Projection|null,b:Projection|null,v:Projection|null,u:Projection|null,colour:string)=>{
      if(!a||!b||!v||!u)return;
      c.fillStyle=colour;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.lineTo(v.x,v.y);c.lineTo(u.x,u.y);c.fill();
    };
    const bg=c.createLinearGradient(0,0,0,h);
    bg.addColorStop(0,tunnel?'#21212b':night?'#19213d':wet?'#727e91':'#6488b2');
    bg.addColorStop(.42,tunnel?'#908273':night?'#676582':wet?'#bcc4cf':'#e4eef5');
    bg.addColorStop(.44,night||tunnel?'#283044':city?'#838181':'#677148');
    bg.addColorStop(1,night?'#161a23':'#242728');
    c.fillStyle=bg;c.fillRect(0,0,w,h);
    let far=null,j=0;
    for(const [index,frame] of road.entries()){
      const near=[proj(frame,-t.width),proj(frame,t.width)];
      if(far){
        fill(far[0],far[1],near[1],near[0],night?wet?'#434c62':'#303444':wet?'#626c76':'#55575a');
        const previous=road[index-1];
        for(const sign of [-1,1]){
          const edge=sign<0?0:1,key=sign<0?'leftWall':'rightWall';
          const a=proj(previous,sign*previous[key]),b=proj(frame,sign*frame[key]);
          const top=tunnel?5:.92;
          fill(a,b,proj(frame,sign*frame[key],top),proj(previous,sign*previous[key],top),
            index%6<3?'#234952':night?'#7b7d91':'#b5b5af');
          const inset=sign*(t.width-.16);
          fill(far[edge],near[edge],proj(frame,inset),proj(previous,inset),'#dfdfd8');
          if(wet||night){
            const o=sign*t.width*.6;
            fill(proj(previous,o),proj(frame,o),proj(frame,o+.56),proj(previous,o+.56),index%5?'#9fc9e311':'#ffedc43b');
          }
        }
      }
      far=near;
      while(j<cars.length&&cars[j].gap>=(road.length-index-1)*5){
        const {r,gap}=cars[j++],p=proj(t.at(d.distance+direction*gap),r.renderOffset??r.offset);
        if(p&&p.x>-p.k&&p.x<w+p.k)drawCar(c,p,r,wet,game.clock,false,direction<0);
      }
    }
    c.fillStyle=night?'#6779b51a':'#38639a16';c.fillRect(0,0,w,h);
  }
}
