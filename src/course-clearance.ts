import type {Circuit,Point3} from './circuit.ts';
// Keep reconstructed buildings and grandstands outside the available road and
// runoff. Each indexed rectangle spans one interval of the circuit.
interface Reservation {
  x:number; y:number; z:number; c:number; s:number; w:number; l:number;
  bottom:number; top:number; station?:number;
}

export class CourseClearance{
  cells=new Map<number,Reservation[]>();
  constructor(track?:Circuit){
    if(!track)return;
    for(let i=0;i<track.points.length;i++){
      // A rail runs straight between two stations, so the wider end bounds the interval.
      const f=track.at((i+.5)*track.step),a=track.frames[i],b=track.frames[(i+1)%track.frames.length];
      const left=Math.max(a.leftWall,b.leftWall),right=Math.max(a.rightWall,b.rightWall),shift=(right-left)/2;
      this.reserve(f.x+shift*f.nx,f.z+shift*f.nz,f.yaw,right+left+.7,track.step*1.3,
        f.y-1,f.y+2,(i+.5)*track.step);
    }
  }
  reserve(x:number,z:number,yaw:number,width:number,length:number,bottom:number,top:number,station?:number){
    const tile={x,z,c:Math.cos(yaw),s:Math.sin(yaw),w:width/2,l:length/2,bottom,top,y:bottom+1,station};
    for(const key of this.keys(x,z,tile.w+tile.l)){
      if(!this.cells.has(key))this.cells.set(key,[]);
      this.cells.get(key)!.push(tile);
    }
  }
  *keys(x:number,z:number,r:number){
    for(let i=Math.floor((x-r)/48);i<=Math.floor((x+r)/48);i++)
      for(let j=Math.floor((z-r)/48);j<=Math.floor((z+r)/48);j++)yield i*65536+j;
  }
  intersects(x:number,z:number,yaw:number,width:number,length:number,bottom:number,top:number){
    const c=Math.cos(yaw),s=Math.sin(yaw),w=width/2,l=length/2;
    for(const key of this.keys(x,z,w+l))for(const road of this.cells.get(key)||[]){
      if(bottom>road.top||top<road.bottom)continue;
      const dx=x-road.x,dz=z-road.z;
      const sep=(a:number,b:number)=>Math.abs(dx*a+dz*b)>w*Math.abs(a*c+b*s)+l*Math.abs(a*s-b*c)+
        road.w*Math.abs(a*road.c+b*road.s)+road.l*Math.abs(a*road.s-b*road.c);
      if(!sep(c,s)&&!sep(s,-c)&&!sep(road.c,road.s)&&!sep(road.s,-road.c))return true;
    }
    return false;
  }
  // True where a point belonging to one part of the lap lies inside the rails of another part.
  crosses(track:Circuit,station:number,x:number,y:number,z:number){
    for(const key of this.keys(x,z,0))for(const road of this.cells.get(key)||[]){
      const gap=Math.abs(station-road.station!);
      if(Math.min(gap,track.length-gap)<45||Math.abs(road.y-y)>2.5)continue;
      const dx=x-road.x,dz=z-road.z;
      if(Math.abs(dx*road.c+dz*road.s)<road.w-.2&&Math.abs(dx*road.s-dz*road.c)<=road.l)return true;
    }
    return false;
  }
  fenceHeight(track:Circuit,station:number,point:Point3){
    let height=3.08;
    const [x,y,z]=point;
    for(const key of this.keys(x,z,0))for(const road of this.cells.get(key)||[]){
      const gap=Math.abs(station-road.station!);
      if(Math.min(gap,track.length-gap)<45||road.y<=y+.8)continue;
      const dx=x-road.x,dz=z-road.z;
      if(Math.abs(dx*road.c+dz*road.s)<=road.w+2&&Math.abs(dx*road.s-dz*road.c)<=road.l+2)
        height=Math.min(height,Math.max(.75,road.y-y-.85));
    }
    return height;
  }
}
