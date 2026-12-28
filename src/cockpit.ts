import {Vector3} from 'three';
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

const HUB_X=384,HUB_Y=217,sections=16;

async function artwork(name:string){
  const img=new Image();
  img.src=assetUrl(name);
  await img.decode();
  return img;
}

// The photographed cuffs flare out at the bottom. Round just that edge
// so each glove can pivot over the wrist without exposing a pointed flap.
function handwheel(image:HTMLImageElement){
  const canvas=document.createElement('canvas');
  canvas.width=image.width;canvas.height=image.height;
  const c=canvas.getContext('2d')!;
  c.scale(canvas.width/768,canvas.height/314);
  c.moveTo(0,0);c.lineTo(768,0);c.lineTo(768,199);c.lineTo(741,199);
  c.bezierCurveTo(736,283,622,279,619,202);c.lineTo(619,314);
  c.lineTo(149,314);c.lineTo(149,202);c.bezierCurveTo(146,279,32,283,27,199);
  c.lineTo(0,199);c.closePath();c.clip();c.drawImage(image,0,0,768,314);
  return canvas;
}

// Bake the shadows inside the elbow into the existing suit fabric once.
// The inside seam is on the opposite edge for the other arm.
function foldedSuit(image:HTMLImageElement,side:number){
  const canvas=document.createElement('canvas');
  const w=canvas.width=image.width,h=canvas.height=image.height;
  const c=canvas.getContext('2d')!;
  c.drawImage(image,0,0);
  c.globalCompositeOperation='source-atop';
  c.translate(side<0?w:0,h*9/sections);
  c.scale(-side*w,h);
  c.rotate(.12);
  c.scale(.85,.105);
  const shadow=c.createRadialGradient(0,0,0,0,0,1);
  shadow.addColorStop(0,'#030509da');shadow.addColorStop(.45,'#03050988');shadow.addColorStop(1,'#03050900');
  c.fillStyle=shadow;c.fillRect(-1,-1,2,2);
  return canvas;
}

// Map a horizontal UV strip onto the two triangles between adjacent arm joints.
function fabric(ctx:CanvasRenderingContext2D,texture:HTMLCanvasElement,lo:Joint,hi:Joint,row:number,rows:number){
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

// Wheel artwork units, with depth increasing towards the driver. The elbow
// lies on the circle where the two fixed-length bones can meet. Bias it
// down and out from the seat, opening out as the hand rises.
export function armPose(side:number,angle:number){
  const c=Math.cos(angle),s=Math.sin(angle);
  const wrist=new Vector3(side*302*c-78*s,side*302*s+78*c,0);
  const shoulder=new Vector3(side*320,360,810);
  const forearm=555,upper=630;
  const axis=shoulder.clone().sub(wrist),reach=axis.length();
  axis.normalize();
  const pole=new Vector3(side,.93+.17*Math.max(0,(wrist.y+200)/200)**2,1);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(reach*reach+forearm*forearm-upper*upper)/(2*reach);
  const radius=Math.sqrt(Math.max(0,forearm*forearm-along*along));
  const elbow=wrist.clone().addScaledVector(axis,along).addScaledVector(pole,radius);
  return {wrist,elbow,shoulder};
}

// Turn the fabric normal around the elbow while keeping the cuff on the grip.
export function sleeveJoints(side:number,angle:number){
  const {wrist,elbow,shoulder}=armPose(side,angle);
  // Keep the lateral motion within the cockpit rails. Apply depth to
  // vertical positions so the shoulder stays below even a portrait crop.
  elbow.y/=1-elbow.z/1230;
  shoulder.y/=1-shoulder.z/1230;
  const dx=elbow.x-wrist.x,dy=elbow.y-wrist.y,fore=Math.hypot(dx,dy);
  const ux=shoulder.x-elbow.x,uy=shoulder.y-elbow.y,upper=Math.hypot(ux,uy);
  // A tighter bend needs more room for the inner seam.
  const cosine=(dx*ux+dy*uy)/(fore*upper);
  const radius=Math.min(fore*.48,upper*.48,54+92*(1-cosine));
  const joints:Joint[]=[];
  for(let i=0;i<=sections;i++){
    // Six rows to the bend, six around it and four down the upper arm.
    const t=clamp((i-6)/6,0,1),u=Math.max(0,(i-12)/4),v=Math.min(1,i/6);
    const a=(1-v)*(fore-radius)+radius*(1-t)**2;
    const b=u*u*(upper-radius)+radius*t*t;
    const x=HUB_X+elbow.x-a*dx/fore+b*ux/upper;
    const y=HUB_Y+elbow.y-a*dy/fore+b*uy/upper;
    const tx=(1-t)*dx/fore+t*ux/upper,ty=(1-t)*dy/fore+t*uy/upper;
    const half=(45+13*Math.sin(v*Math.PI)+6*t+11*u)/Math.hypot(tx,ty);
    joints.push({left:{x:x-ty*half,y:y+tx*half},right:{x:x+ty*half,y:y-tx*half}});
  }
  return joints;
}

function sleeve(ctx:CanvasRenderingContext2D,texture:HTMLCanvasElement,side:number,angle:number,bottom:number,strip?:ArmStrip){
  const joints=sleeveJoints(side,angle);
  let previous;
  for(let i=0;i<=sections;i++){
    const joint=joints[i];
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
  suits:HTMLCanvasElement[];
  cell:HTMLImageElement;
  wheel:HTMLCanvasElement;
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
    this.suits=[foldedSuit(suit,-1),foldedSuit(suit,1)];this.cell=cell;this.wheel=handwheel(wheel);
    this.root=$('cockpit');
    this.root.style.transform='';
    this.canvas=$('driverRig');
    this.ctx=this.canvas.getContext('2d',{willReadFrequently:true})!;
    this.hub=$('wheelAssembly');
    this.setPage(0);
    this.hub.replaceChildren(this.wheel,$('wheelPage'));
    this.display=$('wheelPage').querySelector('canvas')!.getContext('2d',{willReadFrequently:true})!;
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
    const angle=d.suspension.handwheelAngle;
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
      sleeve(c,this.suits[0],-1,angle,bottom,gpu?.arms[0]);
      sleeve(c,this.suits[1],1,angle,bottom,gpu?.arms[1]);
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
