import type {Projection} from './lite-car.ts';
import {assetUrl} from './assets.ts';
import {mod,type RaceEvent} from './data.ts';

// Load the same landscape textures progressively. If the network or an
// image decoder failed during WebGL setup, the track stays driveable.
const loaded=new Map<string,HTMLImageElement>();
export function liteScenery(event:RaceEvent){
  const night=event.light==='night';
  for(const key of ['sky','tree0','tree1','tree2','pit-facade','grandstand','asphalt',
    'building'+(night?2:0),'building'+(night?3:1)]){
    if(loaded.has(key))continue;
    const image=new Image();image.src=assetUrl(key);loaded.set(key,image);
  }
  const texture=(key:string)=>{
    const img=loaded.get(key);
    return img?.naturalWidth?img:null;
  };
  return {
    sky(c:CanvasRenderingContext2D,w:number,h:number,horizon:number,yaw:number,water:number,dryLine:number){
      const image=texture('sky');if(!image)return;
      const span=Math.max(w,h*3.8),start=-mod(yaw/(2*Math.PI)+event.round*.132,1)*span;
      c.globalAlpha=night?.09:water?.30+dryLine*(event.light==='dusk'?.22:.67):event.light==='dusk'?.52:.97;
      for(const left of [start,start+span])
        c.drawImage(image,left,horizon-span*.25,span+1,span*.5);
      c.globalAlpha=1;
    },
    tree(c:CanvasRenderingContext2D,p:Projection,seed:number,variant:number){
      const image=texture('tree'+mod(variant,3));if(!image)return;
      const size=p.k*(10+seed*10);
      if(size<1||size>3*c.canvas.height)return;
      c.globalAlpha=night?.32:.94;
      c.drawImage(image,p.x-size*.4,p.y-size*.88,size*.8,size);
      c.globalAlpha=1;
    },
    building(c:CanvasRenderingContext2D,p:Projection,seed:number,variant:number){
      const image=texture('building'+((night?2:0)+mod(variant,2)));
      const h=p.k*(8+seed*46),w=p.k*(12+seed*8);
      if(h>3*c.canvas.height||w<1)return;
      c.fillStyle=night?'#192137':'#87919a';c.fillRect(p.x-w/2,p.y-h,w,h);
      if(!image)return;
      const rows=Math.ceil(h/w);
      c.globalAlpha=night?.78:.87;
      for(let i=0;i<rows;i++)c.drawImage(image,p.x-w/2,p.y-h+i*h/rows,w,h/rows+.5);
      c.globalAlpha=1;
    },
    // Slice the facade into short pieces so its roof and foundations
    // converge with the track to within a few pixels.
    facade(c:CanvasRenderingContext2D,p:Projection|null,q:Projection|null,pits:boolean,phase:number){
      const image=texture(pits?'pit-facade':'grandstand');
      if(!p||!q||!image||Math.abs(p.x-q.x)<.5)return;
      if(p.x>q.x)[p,q]=[q,p];
      const height=pits?8:7,width=q.x-p.x+.5;
      const top=p.y-p.k*height,far=q.y-q.k*height;
      c.save();
      c.beginPath();c.moveTo(p.x,p.y);c.lineTo(q.x+.5,q.y);
      c.lineTo(q.x+.5,far);c.lineTo(p.x,top);c.closePath();c.clip();
      c.transform(1,(far-top)/width,0,1,p.x,top);
      const bands=pits?6:3,sw=image.naturalWidth/bands;
      c.drawImage(image,mod(phase,bands)*sw,0,sw,image.naturalHeight,0,0,width,Math.max(p.k,q.k)*height);
      c.fillStyle=night?'#0d193764':'#10182c36';c.fillRect(0,0,width,Math.max(p.k,q.k)*height);
      c.fillStyle='#1f2634';c.fillRect(0,0,width,.39*height*p.k/8);
      c.restore();
    },
    asphalt:texture('asphalt')||loaded.get('asphalt')
  };
}
