// Run with Node and three installed. Pass the Android campus-map directory.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib')
const {ShapeUtils, Vector2} = require('three')
const dir = path.resolve(process.argv[2])
const geo = require(path.join(dir, 'geo.json'))
const models = fs.readFileSync(path.join(dir,'structures.bin'))
const trees = fs.readFileSync(path.join(dir,'scenery.bin'))
const out = Buffer.alloc(16*1024*1024)
const site = { solids:[] }
const xy = ([x,y]) => [(x-79.16066)*111320*Math.cos(12.96975*Math.PI/180),(y-12.96975)*110574]
let pos = 0
function vertex([x,y],z,color,id=0) {
  for(const n of [x,y,z]) {out.writeInt16LE(Math.round(n*16),pos);pos+=2}
  out.writeUIntBE(color, pos, 3);pos+=3
  out[pos++] = id
}
function polygon(poly,z,color) {
  const rings=poly.map(r=>r.map(p=>new Vector2(...xy(p))))
  const triangles=ShapeUtils.triangulateShape(rings[0],rings.slice(1))
  const points=rings.flat().map(p=>p.toArray())
  for(const tri of triangles) for(const i of tri) vertex(points[i],z,color)
}
for(const [key,z,color] of [['boundary',-1,0x221e1b],['green',-.9,0x24352a],['water',-.8,0x18404a]]) {
  for(const {geometry:g,properties:p} of geo[key].features)
    for(const poly of g.type==='Polygon'?[g.coordinates]:g.coordinates)
      polygon(poly,z,p?.kind==='dry_ground'?0x61452c:color)
}
for(const [key,z,width,color] of [['wall',-.72,1.6,0x776e61],['rail',-.68,5,0x615953],['rail',-.64,2,0x251f1a],['paths',-.6,2,0x826650],['roads',-.55,6.4,0x120f0e],['roads',-.5,5.1,0x514b45]]) {
  for(const {geometry:g} of geo[key].features) for(const line of g.type==='LineString'?[g.coordinates]:g.coordinates) {
    const pts=line.map(xy)
    for(let i=1;i<pts.length;i++) {
      const [x,y]=pts[i-1],[u,v]=pts[i],d=Math.hypot(u-x,v-y)
      if(!d)continue
      const a=(u-x)*width/(2*d),b=(v-y)*width/(2*d)
      const corners=[[x-b-a*.36,y+a-b*.36],[x+b-a*.36,y-a-b*.36],[u+b+a*.36,v-a+b*.36],[u-b+a*.36,v+a+b*.36]]
      for(const k of [0,1,2,0,2,3])vertex(corners[k],z,color)
    }
  }
}
// A low-poly canopy at each of the app's surveyed placements.
for(let i=0;i<trees.readFloatLE(4);i++) {
  const k=8+trees.readFloatLE(0)*24+i*60
  const x=trees.readFloatLE(k+12),y=trees.readFloatLE(k+28),z=trees.readFloatLE(k+44)
  const r=Math.abs(trees.readFloatLE(k+24))/.87
  const ring=[[x+r,y],[x,y+r],[x-r,y],[x,y-r]]
  for(let j=0;j<4;j++){
    const c=[0x37583c,0x456245,0x354930,0x243f30][j]
    vertex(ring[j],z*.6,c); vertex(ring[(j+1)%4],z*.6,c); vertex([x,y],z+r,c)
  }
}
site.ground=pos/10
const n=models.readInt32LE(4)
for(let i=0;i<n;i++) {
  const k=8+i*56,id=models.readInt32LE(k),first=models.readInt32LE(k+4)
  const x=models.readFloatLE(k+16),y=models.readFloatLE(k+20),height=models.readFloatLE(k+28)
  const f=geo.buildings.features[id],name=id===99?'Pearl Research Park':f.properties.name
  const shape=f.geometry.coordinates[0].map(xy)
  const cx=x+models.readFloatLE(k+40),cy=y+models.readFloatLE(k+44)
  const area=Math.abs(ShapeUtils.area(shape.map(p=>new Vector2(...p))))
  const start=pos/10
  const count=models.readInt32LE(k+12)
  for(let j=0;j<count;j+=3){
    const v=8+56*n+10*(first+j)
    const p=[0,10,20].map(h=>[0,2,4].map(t=>models.readInt16LE(v+h+t)/160))
    const [a,b,c]=p
    const [dx,dy,dz]=b.map((u,t)=>u-a[t]),[ex,ey,ez]=c.map((u,t)=>u-a[t])
    if(Math.hypot(dy*ez-dz*ey,dz*ex-dx*ez,dx*ey-dy*ex)<.55)continue
    const rgb=models[v+9] && j%12<6 ? 0xd19a57 : [6,7,8].reduce((s,t)=>s*256+Math.round(models[v+t]*.41+5),0)
    for(const [u,v,z] of p)vertex([x+u*1.00001,y+v*.99348],z,rgb,id+1)
  }
  site.solids.push({id:id+1,name:name||'',cx,cy,height,area,shape,start,count:pos/10-start,r:models.readFloatLE(k+24)})
}
fs.writeFileSync('data/preview.bin',zlib.gzipSync(out.subarray(0,pos),{level:9}))
fs.writeFileSync('data/preview.json',JSON.stringify(site,(_,v)=>typeof v==='number'?Math.round(v*100)/100:v))
console.log(pos,site.solids.length,site.solids.filter(s=>!s.count).map(s=>s.name))
