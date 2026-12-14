import * as T from 'three';

// Spatial batches keep the far side of a circuit out of the draw list.
const cell = (x,z,size=150) => Math.floor(x/size)+','+Math.floor(z/size);
export class Surface {
  constructor(parent,material,size=150){this.parent=parent;this.material=material;this.tiles=new Map();this.range=0;this.size=size;}
  quad(a,b,c,d,color,u=1,v=1,offset=0,uv=null,tints=null,line=null){
    const key=cell(a[0],a[2],this.size);
    if(!this.tiles.has(key))this.tiles.set(key,{positions:[],colors:[],uvs:[],indices:[]});
    const tile=this.tiles.get(key),n=tile.positions.length/3;
    tile.positions.push(...a,...b,...c,...d);
    for(const tint of tints||[color,color,color,color])tile.colors.push(tint.r,tint.g,tint.b);
    tile.uvs.push(...(uv||[0,offset,u,offset,u,v+offset,0,v+offset]));
    // One spatial tile can contain the main track and the pit apron.
    // Faces outside the track never belong to the drying racing line.
    if(line||tile.line){
      tile.line??=new Array(n).fill(12);
      tile.line.push(...(line||[12,12,12,12]));
    }
    tile.indices.push(n,n+1,n+3,n+1,n+2,n+3);
  }
  finish(){
    for(const t of this.tiles.values()){
      const g=new T.BufferGeometry();
      for(const [key,values,size] of [['position',t.positions,3],['color',t.colors,3],['uv',t.uvs,2]])
        g.setAttribute(key,new T.Float32BufferAttribute(values,size));
      if(t.line)g.setAttribute('lineOffset',new T.Float32BufferAttribute(t.line,1));
      g.setIndex(t.indices);g.computeVertexNormals();g.computeBoundingSphere();
      const mesh=new T.Mesh(g,this.material);mesh.receiveShadow=true;if(this.range)mesh.userData.range=this.range;this.parent.add(mesh);
    }
    this.tiles.clear();
  }
}

// On software WebGL each instance can cost as much as a separate draw.
// Bake the static transforms once per tile. Trees still turn to face the
// eye, so keep their horizontal offset separate from the trunk position.
function staticTile(source,matrices,tints,indices,tree){
  const {position,normal,uv}=source.attributes,n=position.count,total=indices.length*n;
  const g=new T.BufferGeometry(),v=new T.Vector3(),rotation=new T.Matrix3();
  const attribute=(key,size)=>{
    const a=new T.BufferAttribute(new Float32Array(total*size),size);
    g.setAttribute(key,a);return a;
  };
  const p=attribute('position',3),c=tints&&attribute('color',3);
  const normals=!tree&&attribute('normal',3),offset=tree&&attribute('spread',1),tex=tree&&attribute('uv',2);
  const count=source.index.count,Index=total>=65535?Uint32Array:Uint16Array;
  const index=new Index(indices.length*count);
  indices.forEach((id,i)=>{
    const matrix=matrices[id],e=matrix.elements,base=n*i;
    if(!tree)rotation.getNormalMatrix(matrix);
    const width=tree&&Math.hypot(e[0],e[1],e[2]);
    for(let k=0;k<n;k++){
      if(tree){
        p.setXYZ(base+k,e[12],e[13]+position.getY(k)*e[5],e[14]);
        offset.setX(base+k,position.getX(k)*width);
        tex.setXY(base+k,uv.getX(k),uv.getY(k));
      }else{
        v.fromBufferAttribute(position,k).applyMatrix4(matrix);
        p.setXYZ(base+k,v.x,v.y,v.z);
        v.fromBufferAttribute(normal,k).applyNormalMatrix(rotation);
        normals.setXYZ(base+k,v.x,v.y,v.z);
      }
      if(c)tints[id].toArray(c.array,3*(base+k));
    }
    for(let k=0;k<count;k++)index[i*count+k]=base+source.index.getX(k);
  });
  g.setIndex(new T.BufferAttribute(index,1));g.computeBoundingSphere();
  if(tree){
    let margin=0;
    for(const width of offset.array)margin=Math.max(margin,Math.abs(width));
    g.boundingSphere.radius+=margin;
  }
  return g;
}

// Two-triangle scenery such as trees is cheaper to submit in a few large tiles than to cull finely.
export function instanceTiles(parent,geometry,material,matrices,tints,casts=false,size=150,batch=null){
  const tiles=new Map();
  matrices.forEach((matrix,i)=>{
    const e=matrix.elements,key=cell(e[12],e[14],size);
    if(!tiles.has(key))tiles.set(key,[]);
    tiles.get(key).push(i);
  });
  for(const indices of tiles.values()){
    if(batch){
      const tile=staticTile(geometry,matrices,tints,indices,batch==='tree');
      material.vertexColors=!!tints;
      parent.add(new T.Mesh(tile,material));
      continue;
    }
    const mesh=new T.InstancedMesh(geometry,material,indices.length);
    indices.forEach((i,j)=>{mesh.setMatrixAt(j,matrices[i]);if(tints)mesh.setColorAt(j,tints[i]);});
    mesh.computeBoundingSphere();mesh.castShadow=casts;mesh.receiveShadow=casts;parent.add(mesh);
  }
}
