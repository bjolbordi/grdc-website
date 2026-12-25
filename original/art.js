// Original seeded landscape studies. All coordinates use a square print.
function landscape(canvas,scene){
 const W=1400, c=canvas.getContext('2d')
 canvas.width=canvas.height=W
 let seed=4247
 const r=()=> (seed=seed*16807%2147483647)/2147483647
 const grid=Float32Array.from({length:65536},()=>r()-.5)
 function noise(x,y){
   let i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=(i+256*j)&65535
   return (grid[k]*(1-a)+grid[k+1&65535]*a)*(1-b)+(grid[k+256&65535]*(1-a)+grid[k+257&65535]*a)*b
 }
 function terrain(x,y){
   let f=0
   for(let s=256;s>=1;s/=2)f+=noise(x/s,y/s)*s**.87
   return f
 }
 function box(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
 function line(x,y,u,v,color,width=1){
   c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
 }
 function wash(y,end,a,b){
   let g=c.createLinearGradient(0,y,0,end);g.addColorStop(0,a);g.addColorStop(1,b);return g
 }
 const lake=scene==='lake',city=scene==='station'
 box(0,0,W,W,wash(0,680,city?'#87a4ae':'#82a5b5','#fff2da'))
 for(let i=0;i<1800;i++){
   let x=r()*W,y=r()*510
   c.fillStyle='rgba(255,249,227,'+Math.max(0,terrain(x,y*4)/1600)+')'
   c.beginPath();c.ellipse(x,y,10+r()*110,r()*14,0,0,7);c.fill()
 }
 // Draw a relief surface in depth order, with snow on the sunlit slopes.
 if(!lake && !city){
 for(let z=0;z<560;z++){
   let last=0
   for(let x=0;x<W;x++){
     let y=355+Math.abs(x-903)*.21+z*.79+terrain(x+z*.51,z+3456)*1.38+noise(x/90,z/95)*30
     let slope=y-last; last=y
     let light=Math.max(0,Math.min(1,.43-slope*.22+noise(x/18,z/27)*.35))
     let snow=light*170+535-y+terrain(x,z)*.6
     let t=snow>115?1:snow>30?.6:.16
     let v=light*t*144+t*29
     box(x,y,1,9,'rgb('+(85+v)+','+(111+v*.86)+','+(129+v*.69)+')')
   }
 }
 box(0,375,W,630,wash(375,760,'#fff8ed00','#ebdfcd'))
 }
 function pine(x,y,h,color){
   line(x,y,x,y-h,color,Math.max(1,h*.015))
   for(let j=1;j<38;j++){
     let a=j/38, l=h*(.02+.17*a)*(.23+r()*.77)*(j%2?1:-1)
     line(x,y-h+a*h,x+l,y-h+a*h+Math.abs(l)*.59,color,1+h*.018)
   }
 }
 const colors=lake?['#b8b5a3','#989c87','#817f61','#626c52','#344d42']:['#9eafb0','#738e98','#456776','#204453','#0e2b36']
 colors.forEach((col,i)=>{
   for(let x=0;x<W;x++){
     let y=(lake?460:570)+i*115+Math.sin(x/470+3*i)*125+terrain(x,i*832+67)*.64
     if(lake)y-=95
     box(x,y,1,W,col)
     if(x%2===0)pine(x,y+4,4+r()*(4+i*i*3),col)
     if(i>=2 && x%3===0)for(let j=0;j<10;j++){
       let d=r()*520
       pine(x,y+d,6+r()*i*i*3,noise(x/45,d/60)>0?'#081e2429':'#ffeec609')
     }
   }
   if(i<4)box(0,490+i*110,W,800,wash(490+i*110,930+i*112,'#fff4dd00','#e9e3d5bc'))
 })
 if(lake){
   box(0,815,W,600,wash(815,1400,'#a5b5aa','#335b64'))
   for(let i=0;i<4300;i++)box(r()*W,815+r()*585,r()*110,1,r()>.5?'#fff4cf55':'#23434a44')
   for(let x=0;x<W;x+=3)pine(x,1420,20+r()*90+Math.abs(x-650)*.38,'#192e30')
 }else if(city){
   for(let x=-30;x<W;x+=92){
     let y=614-x*.26
     box(x,y,93,W,'#ead7b4');box(x+7,y+98,80,850,'#213b42')
     for(let j=0;j<9;j++){
       box(x+10,y+100+j*97,73,82,j<3?'#769399':'#405965')
       box(x+46,y+100+j*97,3,84,'#182e30')
     }
     box(x,y,13,W,'#ae8969')
   }
   for(let j=0;j<4;j++)line(0,960+j*92,W,596+j*92,'#d2b898',16)
   line(0,623,W,259,'#faebcd',33)
   line(0,660,W,296,'#51493a',39)
 }else{
   for(let x=0;x<W;x+=11)pine(x,1480,120+r()*210+Math.abs(x-500)*.38,'#091e26')
   function cabin(x,y,k){
     c.save();c.translate(x,y);c.scale(k,k)
     line(-13,5,13,-5,'#14222a',7);line(0,0,-8,48,'#18242b',5)
     line(-8,48,10,62,'#18242b',5)
     box(-28,59,67,6,'#172630')
     c.fillStyle='#ae3624';c.beginPath();c.roundRect(-37,64,84,78,13);c.fill()
     box(-33,69,76,45,'#102633');box(-29,72,19,36,'#59737b');box(-6,72,21,36,'#375563')
     box(-34,115,53,20,'#ef5630');box(-26,139,64,5,'#1d2529')
     c.restore()
   }
   line(0,748,W,160,'#172c35',2.2);line(0,754,W,166,'#172c35',1.3)
   cabin(980,336,1.18);cabin(335,607,.55)
 }
 let img=c.getImageData(0,0,W,W),p=img.data
 for(let i=0;i<p.length;i+=4){
   let grain=(r()+r()-1)*23
   for(let j=0;j<3;j++)p[i+j]+=grain
 }
 c.putImageData(img,0,0)
}
