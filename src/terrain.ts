import type {Circuit} from './circuit.ts';
import {clamp} from './data.ts';

export type TerrainGrid=ReturnType<typeof terrainGrid>;

// Interpolate the same two triangles per cell as the rendered plane.
export function groundHeight(grid:TerrainGrid,x:number,z:number){
  const {columns,rows,dx,dz,x0,z0,heights}=grid;
  const col=clamp((x-x0)/dx,0,columns-1),row=clamp((z-z0)/dz,0,rows-1);
  const i=Math.min(columns-2,Math.floor(col)),j=Math.min(rows-2,Math.floor(row));
  const u=col-i,v=row-j,k=j*columns+i;
  if(u+v<=1)return heights[k]*(1-u-v)+heights[k+1]*u+heights[k+columns]*v;
  return heights[k+columns+1]*(u+v-1)+heights[k+1]*(1-v)+heights[k+columns]*(1-u);
}

// The elevation grid can be more than 100 m between samples on low detail.
// A nearest-road lookup at one vertex can put a steep hillside across the
// lower lane of a hairpin. Bound all four corners of every cell touched by
// the road, including the banked edges, pit lane and any lower crossing.
export function terrainGrid(track:Circuit,low:boolean){
  const dem=track.terrain,[x0,z0,x1,z1]=dem.bounds,step=low?2:1;
  const columns=(dem.columns-1)/step+1,rows=(dem.rows-1)/step+1;
  const dx=(x1-x0)/(columns-1),dz=(z1-z0)/(rows-1);
  const heights=new Float32Array(columns*rows);
  for(let z=0;z<rows;z++)for(let x=0;x<columns;x++){
    heights[z*columns+x]=dem.heights[(z*dem.columns+x)*step];
  }
  for(let i=0;i<track.points.length;i++){
    const a=track.points[i],j=(i+1)%track.points.length,b=track.points[j];
    const f=track.frames[i],g=track.frames[j];
    const r=Math.max(f.leftWall,f.rightWall,g.leftWall,g.rightWall)+1;
    const top=Math.min(a[1]-8*Math.abs(f.bank),b[1]-8*Math.abs(g.bank))-1.2;
    const firstX=Math.max(0,Math.floor((Math.min(a[0],b[0])-r-x0)/dx));
    const lastX=Math.min(columns-1,Math.ceil((Math.max(a[0],b[0])+r-x0)/dx));
    const firstZ=Math.max(0,Math.floor((Math.min(a[2],b[2])-r-z0)/dz));
    const lastZ=Math.min(rows-1,Math.ceil((Math.max(a[2],b[2])+r-z0)/dz));
    for(let z=firstZ;z<=lastZ;z++)for(let x=firstX;x<=lastX;x++){
      const k=z*columns+x;
      heights[k]=Math.min(heights[k],top);
    }
  }
  return {columns,rows,dx,dz,x0,z0,heights};
}
