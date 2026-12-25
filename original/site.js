const byId=id=>document.getElementById(id)
const menu=byId('menu')
function toggle(open){
 menu.setAttribute('aria-expanded',String(open))
 byId('nav').classList.toggle('open',open)
}
menu.onclick=()=>toggle(menu.getAttribute('aria-expanded')!=='true')
document.querySelector('header').addEventListener('focusout',e=>{
 if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) toggle(false)
})
document.addEventListener('click',e=>{
 if(!e.target.closest('#menu'))toggle(false)
})
const compactHeader=matchMedia('(max-width:760px)')
// Some engines blur the active link as soon as a media query hides it.
let hiddenControl=null
document.querySelector('header').addEventListener('focusout',event=>{
 if(!event.relatedTarget && !event.target.getClientRects().length){
   hiddenControl=event.target
   requestAnimationFrame(()=>{hiddenControl=null})
 }
})
function syncHeader(){
 const group=document.querySelector('.languages')
 const focused=hiddenControl||document.activeElement
 const hadNavFocus=byId('nav').contains(focused)
 const hadMenuFocus=menu===focused
 hiddenControl=null
 toggle(false)
 if(compactHeader.matches)menu.before(group)
 else byId('nav').after(group)
 if(group.contains(focused))focused.focus({preventScroll:true})
 if(hadNavFocus&&compactHeader.matches)menu.focus({preventScroll:true})
 if(hadMenuFocus&&!compactHeader.matches)byId('nav').querySelector('a').focus({preventScroll:true})
}
syncHeader()
compactHeader.addEventListener('change',syncHeader)
document.addEventListener('keydown',e=>{
 if(e.key==='Escape' && menu.getAttribute('aria-expanded')==='true'){toggle(false);menu.focus()}
})
const paths=[
'M1 32 16 6l8 13 5-9 12 22H1Zm9-15 6 2 4-5m4 5-7 13m12-8 5-4',
'M3 34V12L20 4v30M20 4l18 8v22M0 34h41M9 34V15l5-2v21m12 0V13l6 2v19',
'M1 22 13 10l9 8 6-5 13 9H1Zm3 5h33M10 32h19M21 9a4 4 0 1 1 8 0',
'M1 21 21 10l19 11-19 11Zm7-4 20 11M14 14l20 11M12 27l19-12',
'M1 33h40M4 33V16l11-6 11 6v17M15 10l11-5 12 7v21M10 33V22h10v11m6-17 12-4']
function add(parent,tag,value){
 let el=document.createElement(tag);parent.append(el);if(value)el.textContent=value;return el
}
const one=q=>document.querySelector(q)
const languages=document.querySelectorAll('.languages button')
let language=new URLSearchParams(location.search).get('lang')==='ka'?1:0
let current=0
const tr=pair=>pair[language]
const word=k=>tr(copy[k])
const text=(selector,key)=>one(selector).textContent=word(key)
const label=(selector,key)=>one(selector).setAttribute('aria-label',word(key))
function photo(parent,p,hero=false){
 const image=add(parent,'img')
 image.alt=tr(p.alt)
 image.style.objectPosition=p.focus||'center'
 if(p.focus)image.srcset='mobile/'+p.file+'.jpg 1140w, photos/'+p.file+'.jpg '+(p.file==='mitarbi'?1742:2441)+'w'
 image.sizes=hero?'(max-width:760px) 100vw, 55vw':'(max-width:760px) 90vw, 32vw'
 image.src='photos/'+p.file+'.jpg'
}
const slides=projects.filter(p=>p.focus)
function show(i){
 current=(i+slides.length)%slides.length
 const p=slides[current]
 byId('number').textContent='0'+(current+1)+' / 0'+slides.length+'   '+tr(p.kind)
 byId('featured').textContent=tr(p.name)
 const existing=one('#pictures img')
 if(existing && existing.getAttribute('src')==='photos/'+p.file+'.jpg'){
   existing.alt=tr(p.alt)
   return
 }
 byId('pictures').replaceChildren()
 photo(byId('pictures'),p,true)
}
document.querySelectorAll('.controls button').forEach((b,i)=>b.onclick=()=>show(current+(i?1:-1)))
function render(){
 renderLetter()
 document.documentElement.lang=language?'ka':'en'
 document.title='GRDC | '+word('name')
 one('meta[name=description]').content=word('intro')
 languages.forEach((b,i)=>b.setAttribute('aria-pressed',String(language===i)))
 for(const [selector,key] of Object.entries({'.skip':'skip','.intro .label':'sector','#company h2':'company','#introduction':'intro','#history':'history','#partners':'partners','#records h2':'records','#records p':'note','.heading h2':'index','.heading p':'scope','#team h2':'team','#team .lead':'management','#team .lead+p':'teamNote','#contact h2':'contact','#address':'address','.end span':'review'}))text(selector,key)
 for(const [selector,key] of Object.entries({'.up':'top','.logo':'home','nav':'nav','.gallery':'gallery','.controls button':'prev','.controls button:last-child':'next'}))label(selector,key)
 document.querySelectorAll('nav a').forEach(a=>a.querySelector('span').textContent=word(a.hash.slice(1)))
 menu.firstChild.data=word('menu')+' '
 one('.cta').firstChild.data=word('explore')+' '
 one('address').setAttribute('aria-label',word('contactNote'))
 one('.languages').setAttribute('aria-label',language?'ენა':'Language')
 one('h1').innerHTML=language?'საქართველოს<br> რეკონსტრუქციისა<br> და განვითარების<br> <span>კომპანია</span>':'Georgian<br> Reconstruction<br> <em>and</em> Development<br> <span>Company</span>'
 byId('email').textContent=email
 byId('email').href='mailto:'+email
 show(current)
 const timeline=byId('timeline')
 timeline.replaceChildren()
 records.forEach(([date,source,url,title,body])=>{
   const entry=add(timeline,'article')
   add(entry,'span',date)
   const div=add(entry,'div')
   add(div,'h3',tr(title));add(div,'p',tr(body))
   const link=add(div,'a',source+' ↗')
   link.href=url
 })
 const list=byId('list')
 list.replaceChildren()
 projects.forEach((p,i)=>{
   const entry=add(list,'article'),figure=add(entry,'figure')
   photo(figure,p)
   add(figure,'figcaption',tr(p.kind))
   const body=add(entry,'div')
   const meta=add(body,'div')
   meta.innerHTML='<svg aria-hidden="true" viewBox="0 0 42 42"><path stroke="currentColor" fill="none" stroke-width="1.4" d="'+paths[i%paths.length]+'"/></svg>'
   add(meta,'small',tr(p.type)+'  /  '+tr(p.place))
   add(body,'h3',tr(p.name));add(body,'p',tr(p.text))
   const view=add(body,'button',word('view'))
   view.className='action'
   view.setAttribute('aria-haspopup','dialog')
   view.setAttribute('aria-label',word('view')+', '+tr(p.name))
   view.append(one('#advance svg').cloneNode(true))
   view.onclick=()=>openProject(i)
 })
 byId('people').replaceChildren()
 people.forEach(([file,name,title])=>{
   const row=add(byId('people'),'li')
   const img=add(row,'img');img.alt='';img.src='photos/'+file+'.jpg'
   add(row,'span',tr(name));add(row,'small',tr(title))
 })
}
languages.forEach((b,i)=>b.onclick=()=>{
 const items=()=>Array.from(document.querySelectorAll('#company,#records article,#projects .heading,#list article,#team,#contact'))
 const index=items().findIndex(el=>el.getBoundingClientRect().bottom>innerHeight*.28)
 const anchor=items()[index]
 const shouldAlign=anchor && anchor.getBoundingClientRect().top<innerHeight*.28
 language=i
 const url=new URL(location.href);url.searchParams.set('lang',language?'ka':'en')
 history.replaceState(null,'',url)
 render()
 if(shouldAlign)items()[index].scrollIntoView()
})

const dialog=byId('project')
const frame=byId('frame')
let activeProject=0,activePhoto=0,album=[]
function selectPhoto(n){
 activePhoto=(n+album.length)%album.length
 const image=album[activePhoto]
 const img=add(frame,'img')
 img.alt=tr(image.alt)
 img.src='photos/'+image.file+'.jpg'
 frame.replaceChildren(img)
 byId('legend').textContent=(album.length>1?(activePhoto+1)+' / '+album.length+'    ':'')+tr(image.kind)
 Array.from(byId('thumbs').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===activePhoto)))
}
function openProject(index){
 activeProject=index%projects.length
 const p=projects[activeProject], info=projectArchive[p.file]
 album=[p,...(info.frames||[]).map(([file,alt])=>({file,alt,kind:copy.still}))]
 byId('folio').textContent='0'+(activeProject+1)+' / 0'+projects.length+'    '+tr(p.place)
 text('#dismiss span','close')
 text('#advance span','nextProject')
 label('#backImage','prev');label('#forwardImage','next')
 one('#album .controls').hidden=album.length===1
 byId('thumbs').replaceChildren()
 if(album.length>1)album.forEach((item,i)=>{
   const b=add(byId('thumbs'),'button')
   b.setAttribute('aria-label',(i+1)+'. '+tr(item.alt))
   const img=add(b,'img');img.alt='';img.src='photos/'+item.file+'.jpg'
   b.onclick=()=>selectPhoto(i)
 })
 selectPhoto(0)
 byId('category').textContent=tr(p.type)
 byId('projectTitle').textContent=tr(p.name)
 byId('description').textContent=tr(p.text)
 byId('notes').textContent=tr(info.notes)
 const sources=byId('references')
 sources.replaceChildren()
 add(sources,'a',word('source')+' ↗').href='https://www.grdc.ge/'+(info.page?'project/'+info.page:'#projects')
 if(info.report)add(sources,'a','BMG 2026 ↗').href=info.report
 text('#disclaimer','archive')
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
 byId('dismiss').focus({preventScroll:true})
}
byId('dismiss').onclick=()=>dialog.close()
byId('advance').onclick=()=>openProject(activeProject+1)
byId('backImage').onclick=()=>selectPhoto(activePhoto-1)
byId('forwardImage').onclick=()=>selectPhoto(activePhoto+1)
dialog.onkeydown=e=>{
 if(!e.target.closest('#album,#dismiss')||album.length<2||e.altKey||e.metaKey||e.ctrlKey)return
 const dest={ArrowRight:activePhoto+1,ArrowLeft:activePhoto-1,Home:0,End:album.length-1}[e.key]
 if(typeof dest==='number'){
   e.preventDefault()
   selectPhoto(dest)
   if(e.target.closest('#thumbs'))byId('thumbs').children[activePhoto].focus()
 }
}
// Keep scrolling and pinch zoom native. Only a deliberate horizontal gesture changes a slide.
function enableSwipe(surface,step){
 let start=null
 surface.addEventListener('pointerdown',e=>{
   if(!e.isPrimary){start=null;return}
   if(e.button!==0||e.target.closest('button,a'))return
   start={id:e.pointerId,x:e.clientX,y:e.clientY}
   if(e.pointerType==='mouse')surface.setPointerCapture(e.pointerId)
 })
 surface.addEventListener('pointercancel',()=>{start=null})
 surface.addEventListener('pointerup',e=>{
   if(!start||start.id!==e.pointerId)return
   const dx=e.clientX-start.x,dy=e.clientY-start.y
   start=null
   if(Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy)*1.4)step(dx<0?1:-1)
 })
}
enableSwipe(frame,delta=>{if(album.length>1)selectPhoto(activePhoto+delta)})
enableSwipe(one('.gallery'),delta=>show(current+delta))

const fields=['sender','reply','message'].map(byId)
const output=byId('output')
function validate(input){
 const invalid=!input.value.trim()||!input.validity.valid||
   (input.type==='email'&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.value))
 input.setAttribute('aria-invalid',String(invalid))
 byId(input.id+'Error').textContent=invalid?word(input.id+'Error'):''
 return !invalid
}
function buildDraft(){
 const [name,address,body]=fields.map(f=>f.value.trim())
 const value=body+'\n\n'+name+'\n'+address
 byId('draft').value=value
 const uri='mailto:'+email+'?subject='+encodeURIComponent(word('subject'))+'&body='+encodeURIComponent(value.replaceAll('\n','\r\n'))
 byId('handoff').href=uri
 output.hidden=false
}
function renderLetter(){
 for(const id of ['write','instructions','ready'])text('#'+id,id)
 text('#letter button span','prepare');text('#handoff','openMail')
 label('#draft','draft')
 fields.forEach(input=>{
   text('label[for="'+input.id+'"]',input.id)
   if(input.hasAttribute('aria-invalid'))validate(input)
 })
 if(!output.hidden)buildDraft()
}
fields.forEach(input=>{
 input.oninput=()=>{
   output.hidden=true
   byId('handoff').removeAttribute('href')
   byId('draft').value=''
   if(input.hasAttribute('aria-invalid'))validate(input)
 }
})
byId('letter').onsubmit=e=>{
 e.preventDefault()
 const errors=fields.filter(f=>!validate(f))
 if(errors.length){
   errors[0].focus({preventScroll:true})
   errors[0].scrollIntoView({block:'center'})
   return
 }
 buildDraft()
 byId('ready').focus({preventScroll:true})
 output.scrollIntoView({block:'start'})
}
render()
