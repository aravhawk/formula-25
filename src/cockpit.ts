import type {PlayerCar} from './field.ts';
import type {DriverView} from './driver-view.ts';
import type {GrandPrix} from './racing.ts';
import type {RaceWorld} from './world.ts';
import {Interior,type ArmStrip} from './interior.ts';
import {assetUrl} from './assets.ts';
import {instruments,pages,readings,type WheelReadings} from './instruments.ts';
import {clamp} from './data.ts';

import {element as $} from './dom.ts';

interface Point {x:number; y:number}
interface Joint {left:Point; right:Point}

const HUB_X=384,HUB_Y=217,sections=12;

async function artwork(name:string){
  const img=new Image();
  img.src=assetUrl(name);
  await img.decode();
  return img;
}

// Map a horizontal UV strip onto the two triangles between adjacent arm joints.
function fabric(ctx:CanvasRenderingContext2D,texture:HTMLImageElement,lo:Joint,hi:Joint,row:number,rows:number){
  const top=row*texture.height/rows,height=texture.height/rows,width=texture.width;
  const triangles=[[lo.left,lo.right,hi.left,0],[hi.right,hi.left,lo.right,1]] as const;
  for(const [a,b,c,reverse] of triangles){
    ctx.save();
    const sign=reverse?-1:1;
    const xx=(b.x-a.x)*sign/width,xy=(b.y-a.y)*sign/width;
    const yx=(c.x-a.x)*sign/height,yy=(c.y-a.y)*sign/height;
    const x0=reverse?a.x-xx*width-yx*height:a.x;
    const y0=reverse?a.y-xy*width-yy*height:a.y;
    ctx.transform(xx,xy,yx,yy,x0,y0);
    // A small shared edge covers antialiasing between neighboring triangles.
    ctx.beginPath();
    if(reverse){ctx.moveTo(width+1,height+.8);ctx.lineTo(-2,height+.8);ctx.lineTo(width+1,-1);}
    else{ctx.moveTo(-1,-.8);ctx.lineTo(width+2,-.8);ctx.lineTo(-1,height+1);}
    ctx.closePath();ctx.clip();
    ctx.drawImage(texture,0,top,width,height,0,-.4,width,height+.8);
    ctx.restore();
  }
}

function sleeve(ctx:CanvasRenderingContext2D,texture:HTMLImageElement,side:number,angle:number,bottom:number,strip?:ArmStrip){
  const co=Math.cos(angle),si=Math.sin(angle);
  // The wrist lives inside the glove cuff. The elbow stays beside the driver's seat.
  const dx=side*305,dy=119;
  const wx=HUB_X+dx*co-dy*si,wy=HUB_Y+dx*si+dy*co;
  const ex=HUB_X+side*442,ey=Math.max(bottom+165,wy+150);
  const reach=clamp((ey-wy)*.46,80,220);
  const tx=side*.25*co-.968*si,ty=side*.25*si+.968*co;
  const bx=wx+reach*tx,by=wy+reach*ty;
  const cx=ex-side*28,cy=ey-Math.min(185,(ey-wy)*.38);
  let previous;
  for(let i=0;i<=sections;i++){
    const t=i/sections,u=1-t;
    const x=u*u*u*wx+3*u*u*t*bx+3*u*t*t*cx+t*t*t*ex;
    const y=u*u*u*wy+3*u*u*t*by+3*u*t*t*cy+t*t*t*ey;
    const vx=u*u*(bx-wx)+2*t*u*(cx-bx)+t*t*(ex-cx);
    const vy=u*u*(by-wy)+2*t*u*(cy-by)+t*t*(ey-cy);
    const half=(46+11*Math.min(1,t*5)+24*Math.sin(t*Math.PI*.55))/Math.max(.01,Math.hypot(vx,vy));
    const joint={left:{x:x-vy*half,y:y+vx*half},right:{x:x+vy*half,y:y-vx*half}};
    if(strip){
      strip.setXYZ(i*2,joint.left.x-HUB_X,joint.left.y-HUB_Y,0);
      strip.setXYZ(i*2+1,joint.right.x-HUB_X,joint.right.y-HUB_Y,0);
    }else if(previous&&Math.min(previous.left.y,previous.right.y,joint.left.y,joint.right.y)<bottom+1)
      fabric(ctx,texture,previous,joint,i-1,sections);
    previous=joint;
  }
  if(strip)strip.needsUpdate=true;
}

export class Cockpit {
  suit:HTMLImageElement;
  cell:HTMLImageElement;
  wheel:HTMLImageElement;
  root:HTMLElement;
  canvas:HTMLCanvasElement;
  ctx:CanvasRenderingContext2D;
  hub:HTMLElement;
  display:CanvasRenderingContext2D;
  declare page:number;
  declare width:number;
  declare height:number;
  declare scale:number;
  declare hubY:number;
  declare pixels:number;
  declare angle:number;
  declare brightness?:number;
  declare soft?:boolean;
  declare gpu?:Interior|null;
  declare previous:WheelReadings|null;
  static async create(){
    const [cell,wheel,suit]=await Promise.all(['driver-cell','handwheel','nomex'].map(artwork));
    document.querySelector<HTMLElement>('.driver-cell')!.style.backgroundImage='url("'+cell.src+'")';
    return new Cockpit(wheel,suit,cell);
  }
  constructor(wheel:HTMLImageElement,suit:HTMLImageElement,cell:HTMLImageElement){
    this.suit=suit;this.cell=cell;this.wheel=wheel;
    this.root=$('cockpit');
    this.root.style.transform='';
    this.canvas=$('driverRig');
    this.ctx=this.canvas.getContext('2d',{willReadFrequently:true})!;
    this.hub=$('wheelAssembly');
    this.setPage(0);
    this.hub.style.backgroundImage='url("'+wheel.src+'")';
    this.display=this.hub.querySelector('canvas')!.getContext('2d',{willReadFrequently:true})!;
  }
  setPage(page:number){
    this.page=page;
    const title=pages[page]+' · Change wheel display (M)';
    const button=$('wheelPage');button.setAttribute('aria-label',title);
  }
  nextPage(){this.setPage((this.page+1)%pages.length);}
  resize(w:number,h:number){
    const cw=Math.min(w,h*1.4),ch=h*.67,ratio=Math.min(devicePixelRatio||1,1.75);
    this.canvas.width=Math.ceil(cw*ratio);this.canvas.height=Math.ceil(ch*ratio);
    this.canvas.style.width=cw+'px';this.canvas.style.height=ch+'px';
    this.scale=Math.min(h*.00106,w/875)*ratio;
    this.hubY=(ch-h*.185)*ratio;
    const scale=this.pixels=this.scale/ratio;
    this.hub.style.width=768*scale+'px';this.hub.style.height=314*scale+'px';
    this.hub.style.left=(w/2-HUB_X*scale)+'px';this.hub.style.top=(h*.815-(HUB_Y-88)*scale)+'px';
    this.width=w;this.height=h;this.previous=null;this.angle=Infinity;
  }
  draw(d:PlayerCar,eye:DriverView,light:number,game:GrandPrix,world:RaceWorld){
    const gpu=world?.mirrors?(world.interior??=new Interior(world,this,sections)):null;
    if(gpu!==this.gpu){
      this.root.classList.toggle('lit',!!gpu);
      this.soft=$('race').classList.contains('soft-halo');
      this.gpu=gpu;this.angle=Infinity;
    }
    const angle=d.directWheel?1.92*clamp(d.suspension.steerAngle/.40,-1,1):
      1.92*Math.tanh(d.suspension.steerAngle*9.2/1.92);
    const pose=readings(d,game,this.page);
    // The lightweight cockpit uses CSS artwork instead of a texture with
    // clamped borders. Allow for head travel at the edges of the screen.
    const x=eye.cellX*this.height,limit=this.width*.011;
    this.root.style.transform='translate3d('+(gpu?x:clamp(x,-limit,limit))+'px,'+eye.cellY*this.height+'px,0)'+
      (gpu?'':' scale(1.024,1.032)');
    const brightness=gpu?100:Math.round(100*(.70+.30*light));
    if(this.brightness!==brightness){
      this.root.style.filter='brightness('+brightness+'%)';
      this.brightness=brightness;
    }
    if(Math.abs(this.angle-angle)>=.001){
      this.angle=angle;this.hub.style.transform='rotate('+angle+'rad)';
      const {ctx:c,canvas,scale}=this;
      if(!gpu){
        c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);
        c.setTransform(scale,0,0,scale,canvas.width/2-HUB_X*scale,this.hubY-HUB_Y*scale);
      }
      const bottom=HUB_Y+(canvas.height-this.hubY)/scale;
      sleeve(c,this.suit,-1,angle,bottom,gpu?.arms[0]);
      sleeve(c,this.suit,1,angle,bottom,gpu?.arms[1]);
    }
    if(gpu&&world.mirrors)gpu.draw(world,d,eye,this,light);
    const previous=this.previous;
    if(!previous||pose.some((v,i)=>v!==previous[i])){
      this.previous=pose;
      this.display.setTransform(2,0,0,2,-259*2,-104*2);
      this.display.clearRect(259,104,250,132);
      instruments(this.display,pose);
    }
  }
}
