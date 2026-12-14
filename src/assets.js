export const assetUrl=name=>'./assets/'+name+'.webp';
const countries='au cn jp bh sa us it mc es ca at gb be hu nl it az sg us mx br us qa ae'.split(' ');
export const flag=round=>'/assets/flags/'+countries[round-1]+'.svg';
export async function seasonData(name){
  const response=await fetch('./season/'+name+'.json');
  if(!response.ok)throw Error('Season resource unavailable: '+name);
  return response.json();
}
