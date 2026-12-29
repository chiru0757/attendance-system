let year='',rawSessions=[],busy=false
function setYear(v){
  year=v
  db.sessions=rawSessions.filter(r=>!year||(r.year||'Earlier')===year)
  db.requests=db.sessions.flatMap((r,i)=>r.requests.map(x=>({...x,r:i}))).reverse()
}
function yearPicker(){
  const years=[...new Set([...(db.years||[]),...rawSessions.map(r=>r.year||'Earlier')])]
  return years.length?'<select aria-label="Academic year" onchange="setYear(this.value);render()"><option value="">All years</option>'+years.map(y=>'<option '+(y===year?'selected':'')+'>'+esc(y)+'</option>').join('')+'</select>':''
}
function statusView(){
  let a=db.sessions.filter(r=>r.d===day()&&!r.done&&visible(r)).sort((a,b)=>b.time.localeCompare(a.time)),time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})
  let r=a.find(r=>r.time<=time)||a.at(-1)
  let unread=db.requests.filter(x=>manager()?x.state==='Pending':x.state!=='Pending').length
  let assigned=Object.entries(db.mentors||{}).filter(([k,v])=>v===db.me.login).map(([k])=>db.groups[k]).filter(Boolean)
  return '<div class="row tools"><div><b>Hello, '+esc(db.me.name)+'</b><small>'+(assigned.length?'Class teacher · '+esc(assigned.join(', ')):role()+' · '+(db.year||'All academic years'))+'</small></div><div class=bar>'+
    (role()==='Student'?btn('Scan QR','studentScan()','primary'):'')+btn('Search','findAnything()')+btn('Widgets','widgets()')+btn('&#128276; '+unreadCount(),"go('Notifications')")+btn('Account','accountMenu()')+'</div></div>'+
    (r?'<div class="row next"><div><b>'+(r.time<=time?'Latest pending class':'Next class')+' · '+esc(r.time)+'</b><p>'+esc(db.groups[r.g]+' · '+db.subjects[r.s])+' · P'+r.p+'</p></div>'+(isStu()?(r.scanned?'Scan received':'Awaiting submission'):btn('Open register','openMark('+db.sessions.indexOf(r)+')'))+'</div>':'')
}
function alerts(){
  let notes=db.requests.map(x=>esc(db.people[x.i].name)+' · '+labels[x.v]+' · '+x.state)
  for(const r of db.sessions.filter(r=>!r.done&&r.d<=day()&&visible(r)).reverse())notes.push(esc(r.d+' · '+db.groups[r.g]+' P'+r.p)+(r.locked?' · Locked':' · Awaiting submission'))
  db.people.forEach((p,i)=>{if(!p||p.off||!visible(p))return
    const v=historyFor(i)
    if(v.length&&rate(v)<db.limit)notes.push(esc(p.name)+' · Attendance '+pct(v))
    const days=[...new Set(records().filter(r=>r.m[i]!=null).map(r=>r.d))].slice(-3)
    if(days.length===3&&records().filter(r=>days.includes(r.d)&&r.m[i]!=null).every(r=>r.m[i]===1))notes.push(esc(p.name)+' · Absent for three class days')
  })
  panel('Notifications',notes.map(n=>'<p class=item>'+n+'</p>').join('')||'<p>All caught up</p>')
}
function panel(name,html){
  if($('modal').open)$('modal').close()
  $('modal').innerHTML='<div class=row><h2>'+name+'</h2>'+btn('Close',"$('modal').close()")+'</div><br>'+html
  $('modal').showModal()
}
function accountMenu(){
  panel('My account','<div class=bar>'+btn('Password',"$('modal').close();passwordForm()")+btn('Recovery code',"$('modal').close();newRecovery()")+btn('Light / dark','toggleTheme()')+'</div><label>Profile picture<input type=file accept="image/*" onchange="uploadPhoto(this)"></label>'+btn('Sign out','logout()'))
}
function newRecovery(){
  dialog('Generate a one-time code',field('Current password','cur','','password'),async()=>{
    let current=$('cur').value
    try{let r=await api('recovery',{current});panel('Save this privately','<p>Use once to reset your password. Replaces your previous code.</p><code>'+esc(r.code)+'</code>')}catch(e){alert(e.message)}
  })
}
function recover(){
  dialog('Activate or recover',field('Username','user2')+field('One-time code','code2')+field('New password','pass2','','password','minlength=12'),async()=>{
    try{await api('recover',{login:$('user2').value,code:$('code2').value,password:$('pass2').value});toast('Password saved. Sign in now.')}catch(e){alert(e.message)}
  })
}
async function jpeg(file,max){
  if(!file)return ''
  if(file.size>10000000||!file.type.startsWith('image/'))throw Error('Use an image under 10 MB')
  const im=await createImageBitmap(file),scale=Math.min(1,max/Math.max(im.width,im.height)),c=document.createElement('canvas')
  c.width=im.width*scale;c.height=im.height*scale;c.getContext('2d').drawImage(im,0,0,c.width,c.height);im.close()
  let result=c.toDataURL('image/jpeg',0.73)
  if(result.length>590000)throw Error('Use a smaller image')
  return result
}
async function uploadPhoto(input){
  try{const data=await jpeg(input.files[0],200);if(data){$('modal').close();await mutate('photo',{data})}}catch(e){alert(e.message)}
}
async function proof(i){
  let x=db.requests[i],r=db.sessions[x.r]
  try{let a=await api('proof',{id:r.id,key:x.key});panel('Supporting document','<img style="width:100%" alt="Uploaded document" src="'+esc(a.body)+'">')}catch(e){alert(e.message)}
}
function extraSettings(){
  return '<section><h2>College controls</h2><p>Active year · '+(db.year||'Choose a year')+' &nbsp; Faculty deadline · '+(db.lockHours?db.lockHours+' hours after class starts':'Off')+'</p><div class=bar>'+
  btn('Academic year','academicYear()')+btn('Register deadline','lockForm()')+btn('Class teacher','mentor()')+btn('Bulk accounts','bulk()')+btn('Discipline import','discipline()')+btn('Backup history','versions()')+btn('Download records','backup()')+'</div></section><br>'
}
function academicYear(){dialog('Academic year',field('Year for new periods','yr',db.year||'2026-27','text','pattern="[0-9]{4}-[0-9]{2}"'),()=>mutate('year',{year:$('yr').value}))}
function lockForm(){dialog('Faculty deadline',field('Hours after start · 0 disables deadline','hours',db.lockHours||0,'number','min=0 max=720')+'<p>HOD and administrator can still submit or correct locked periods.</p>',()=>mutate('policy',{hours:+$('hours').value}))}
function mentor(){
  if(!db.groups.length)return toast('Create a section first')
  dialog('Assign class teacher',select('Section','mg',db.groups,0)+'<div id=mt></div>',()=>{
    const gr=+$('mg').value,t=facultyFor(gr)[+$('mf').value]
    if(!t)return false
    mutate('mentor',{g:gr,teacher:t.login})
  })
  $('mg').onchange=()=>{$('mt').innerHTML=select('Faculty','mf',facultyFor(+$('mg').value).map(a=>a.name),0)}
  $('mg').onchange()
}
function fileSave(name,body,type='application/json'){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
async function backup(){try{fileSave('RNS-records-'+day()+'.json',JSON.stringify(await api('backup')))}catch(e){alert(e.message)}}
async function versions(){
  try{
    let rows=await api('versions')
    panel('Automatic history','<p>Previous versions are saved before edits. Latest 60 shown. Download a copy to review before correcting a register.</p><div id=versions></div>')
    for(const x of rows){
      let el=document.createElement('button')
      el.textContent=x.at+' UTC · '+x.k.slice(0,14)+' · v'+x.version
      el.onclick=async()=>fileSave('record-'+x.version+'.json',JSON.stringify(await api('snapshot',x)))
      $('versions').append(el)
    }
    if(!rows.length)$('versions').textContent='No edits yet'
  }catch(e){alert(e.message)}
}
function bulk(){
  if(!db.groups.length)return toast('Add a class first')
  dialog('Activate a class',select('Section','bg',db.groups,0)+'<p>Creates logins for active students without accounts. Save the one-time activation CSV privately and issue each student only their own code.</p>',async()=>{
    const gr=+$('bg').value,existing=new Set(db.staff.filter(x=>x.role==='Student').map(x=>JSON.parse(x.scope)[0]))
    let ids=db.people.map((a,i)=>a.g===gr&&!a.off&&!a.pending&&!existing.has(i)?i:-1).filter(i=>i>=0)
    if(!ids.length)return toast('No new accounts needed')
    const rows=[]
    try{while(ids.length)rows.push(...(await api('bulk',{items:ids.splice(0,30)})).accounts)}
    catch(e){alert(e.message)}finally{if(rows.length)csvFile('Private-activation',[['Username','Name','One-time code'],...rows]);await refresh()}
  })
}
function csvFile(name,rows){
  fileSave(name+'.csv','\ufeff'+rows.map(r=>r.map(x=>'"'+(/^[\s=+@-]/.test(x)?"'":'')+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n'),'text/csv')
}
function parseCSV(s){
  let rows=[],row=[],v='',q=false
  for(let i=0;i<s.length;i++){
    const c=s[i]
    if(c==='"'){if(q&&s[i+1]==='"'){i++;v+='"'}else q=!q}
    else if(!q&&(c===','||c==='\n')){row.push(v.trim());v='';if(c==='\n'){rows.push(row);row=[]}}
    else v+=c
  }
  if(row.length||v)rows.push([...row,v.trim()])
  return rows
}
function discipline(){
  dialog('Discipline records','<p>In the <a target="_blank" rel="noopener" href="https://rnsfgc-discipline.pages.dev/">staff portal</a>, export all cases as CSV. This replaces summaries for matching register numbers only.</p><input type=file required id=dc accept=".csv">',async()=>{
    try{
      let [header,...rows]=parseCSV((await $('dc').files[0].text()).replace(/^\uFEFF/,''))
      if(header[0]!=='Case'||header[1]!=='ID'||header[9]!=='Status')throw Error('Choose the Discipline Management case export')
      let groups=new Map(),ignored=0
      for(const r of rows){
        let reg=r[1]?.trim().toUpperCase()
        if(!db.people.some(a=>a.reg===reg)){ignored++;continue}
        if(!groups.has(reg))groups.set(reg,[])
        groups.get(reg).push([r[0],r[4],r[6],r[9]])
      }
      let items=[...groups].map(([reg,events])=>({reg,events}))
      if(!items.length)return alert('No matching student IDs')
      if(!confirm('Update '+items.length+' student summaries? '+ignored+' unmatched rows will be skipped.'))return
      while(items.length)await api('discipline',{items:items.splice(0,60)})
      await refresh();toast('Discipline summaries saved')
    }catch(e){alert(e.message)}
  })
}
function profileView(i){
  const a=db.people[i],v=historyFor(i),events=db.discipline?.[a.reg]||[]
  panel(esc(a.name),'<div id=portrait></div>'+(admin()?'<label>Student photo<input type=file accept="image/*" onchange="attachPhoto('+i+',this)"></label>':'')+'<div class=bar>'+btn('Individual PDF',"$('modal').close();studentReport("+i+")")+'</div><p>'+esc(a.reg+' · '+db.groups[a.g])+'</p><h2>'+pct(v)+' attendance</h2><p>'+v.length+' classes · '+v.filter(x=>x===2).length+' late arrivals</p>'+eligibility(v)+(manager()?'<br><br><h3>Discipline · imported records</h3>'+table('Case|Category|IST|Status',events.map(r=>r.map(esc))):''))
  portrait(i)
}
function insights(list){
  if(isStu())return ''
  let grouped=new Map(),absence=[]
  for(const r of db.sessions.filter(r=>visible(r)&&r.d>=start&&r.d<=date&&(subject<0||r.s===subject))){
    const key=r.teacher
    if(!grouped.has(key))grouped.set(key,[0,0])
    grouped.get(key)[r.done?0:1]++
  }
  for(const r of list)for(const i in r.m)if(r.m[i]===1)absence.push([r.d,'P'+r.p,db.groups[r.g],db.subjects[r.s],db.people[i].reg,db.people[i].name])
  return '<br><section><h2>Faculty workload</h2>'+table('Faculty|Submitted|Pending',[...grouped].map(([k,v])=>[esc(k),...v]))+'</section><br><section><div class=row><h2>Absentees · '+absence.length+'</h2>'+btn('Export absentees','exportAbsences()')+'</div>'+table('Date|Period|Class|Subject|ID|Name',absence.slice(0,100).map(r=>r.map(esc)))+'<p>Showing up to 100 rows. Export includes all matches.</p></section>'
}
function exportAbsences(){csvFile('Absentees',[csvRows[0],...csvRows.slice(1).filter(x=>x[6]==='Absent')])}
function eligibilityList(){
  let rows=[['ID','Student','Subject','Attended','Classes','Rate','Attendance requirement']]
  db.people.forEach((p,i)=>{
    if(!p)return
    db.subjects.forEach((s,j)=>{
      const a=records().filter(r=>r.s===j&&r.d>=start&&r.d<=date&&(subject<0||subject===j)&&r.m[i]!=null).map(r=>r.m[i])
      if(a.length)rows.push([p.reg,p.name,s,a.filter(v=>[0,2,3].includes(v)).length,a.length,pct(a),rate(a)<db.limit?'Below minimum':'Meets minimum'])
    })
  })
  csvFile('Eligibility-review',rows)
}
function letter(i){
  const p=db.people[i],a=records().filter(r=>r.d>=start&&r.d<=date&&(subject<0||r.s===subject)&&r.m[i]!=null).map(r=>r.m[i])
  $('app').innerHTML='<section class=letter><img width=80 src="/crest.webp"><h1>RNS First Grade College</h1><p>Attendance notice · '+long(day())+'</p><br><h2>'+esc(p.name+' · '+p.reg)+'</h2><p>'+esc(db.groups[p.g])+'</p><br><p>Dear student,</p><p>Your attendance in '+esc(db.subjects[subject]||'the selected classes')+' from '+(start||'the first recorded class')+' through '+date+' is '+pct(a)+'. You attended '+a.filter(x=>[0,2,3].includes(x)).length+' of '+a.length+' classes. The minimum is '+db.limit+'%.</p><p>Please meet your class teacher to review your attendance and report any discrepancies.</p><br><br><p>Class teacher __________________ &nbsp; Head of department __________________</p><br><div class=bar>'+btn('Print / PDF','print()','primary')+btn('Back','render()')+'</div></section>'
}
function studentScan(){scanner('qr_code',async code=>{await api('scan',{code});await refresh();toast('Check-in received. Faculty will confirm attendance.')})}
function cardScan(){scanner('code_128',async reg=>{
  let i=Object.keys(marks).find(k=>db.people[k].reg===reg.trim().toUpperCase())
  if(i==null)throw Error('ID not in this class')
  marks[i]=0;stash();render();toast(db.people[i].name+' marked present')
})}
function scanner(kind,apply){
  panel(kind==='qr_code'?'Check in':'Scan a student ID','<video playsinline muted style="width:100%;max-height:240px"></video><p id=cam>Allow camera access or enter the code.</p>'+field(kind==='qr_code'?'Class code':'Register number','manual')+btn('Confirm','void 0','primary'))
  let video=$('modal').querySelector('video'),stream,closed=false
  $('modal').addEventListener('close',()=>{closed=true;stream?.getTracks().forEach(t=>t.stop())},{once:true})
  const accept=async value=>{if(closed||!value)return;closed=true;$('modal').close();try{await apply(value.trim())}catch(e){alert(e.message)}}
  $('modal').querySelector('.primary').onclick=()=>accept($('manual').value)
  async function run(){
    try{
      let detector=new BarcodeDetector({formats:kind==='qr_code'?[kind]:[kind,'qr_code','code_39']})
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}})
      if(closed)return stream.getTracks().forEach(t=>t.stop())
      video.srcObject=stream;await video.play()
      while(!closed){
        let found=await detector.detect(video)
        if(found.length)return accept(found[0].rawValue)
        await new Promise(r=>setTimeout(r,350))
      }
    }catch{if(!closed)$('cam').textContent='Camera scanning unavailable. Enter the code manually.'}
  }
  run()
}
function classroomQR(){
  const r=db.sessions[edit]
  panel('Class check-in','<div id=qr></div><p id=hits></p><p>Refreshes every 30 seconds. Only signed-in students on this roster can check in. Review scans before submitting.</p>'+btn('Review scans','void 0','primary'))
  let active=true
  const update=async()=>{
    try{
      let {code}=await api('code',{id:r.id})
      if(!active)return
      let grid=qrGrid(code),p=''
      grid.forEach((line,y)=>line.forEach((black,x)=>{if(black)p+='M'+x+' '+y+'h1v1h-1Z'}))
      $('qr').innerHTML='<svg viewBox="-4 -4 41 41" style="background:white;width:100%" shape-rendering="crispEdges"><path d="'+p+'"/></svg><code>'+code+'</code>'
    }catch(e){if(active){$('modal').close();alert(e.message)}}
  }
  const review=async apply=>{
    try{
      let ids=await api('scans',{id:r.id})
      if(!active)return
      $('hits').textContent=ids.length+' of '+Object.keys(marks).length+' checked in'
      if(apply&&confirm('Set '+ids.length+' scanned students present and all others absent for review? This replaces the current unsaved marks.')){
        for(let i in marks)marks[i]=ids.includes(+i)?0:1
        stash();$('modal').close();render()
      }
    }catch(e){toast(e.message)}
  }
  let rotate=setInterval(update,30000),poll=setInterval(()=>review(false),4000)
  $('modal').addEventListener('close',()=>{active=false;clearInterval(rotate);clearInterval(poll)},{once:true})
  $('modal').querySelector('.primary').onclick=()=>review(true)
  update();review(false)
}
function qrActions(r){
  return !r.done&&!r.locked&&r.d<=day()?'<div class=bar>'+btn('Device CSV','deviceImport()')+(r.d===day()?btn('Class QR','classroomQR()','light'):'')+btn('Scan ID','cardScan()')+btn('All absent','allMark(1)')+btn('All present','allMark(0)')+'</div>':''
}
function allMark(v){if(confirm('Set every mark to '+labels[v]+'?')){Object.keys(marks).forEach(i=>marks[i]=v);stash();render()}}
async function watch(){
  if(!db?.me||document.hidden||$('modal').open||edit>=0||busy||!navigator.onLine||document.activeElement?.matches('input,textarea,select'))return
  busy=true
  try{
    let result=await api('stamp')
    if(result.stamp!==db.stamp&&edit<0&&!$('modal').open){
      let current=await api('load')
      if(edit<0&&!$('modal').open&&current.me&&current.me.login===db.me.login){
        db=current;rawSessions=db.sessions;setYear(year);render()
      }
    }
  }catch(e){if(e.message==='Please sign in again')location.reload()}finally{busy=false}
}
function shareNotice(i){
  const p=db.people[i],a=records().filter(r=>r.d>=start&&r.d<=date&&(subject<0||r.s===subject)&&r.m[i]!=null).map(r=>r.m[i])
  const message='Dear '+p.name+', your attendance for '+(db.subjects[subject]||'the selected classes')+' through '+date+' is '+pct(a)+' against the minimum of '+db.limit+'%. Please meet your class teacher to review your record. RNS First Grade College.'
  panel('Review warning', '<p>'+esc(message)+'</p><p>Check the recipient before sending.</p><div class=bar><a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text='+encodeURIComponent(message)+'">WhatsApp draft</a><a href="mailto:?subject=Attendance%20notice&body='+encodeURIComponent(message)+'">Email draft</a></div>')
}
function forecast(){
  const a=historyFor(student),n=db.sessions.filter(r=>!r.done&&r.d>=today&&visible(r)).length
  if(!a.length||!n)return ''
  let count=a.filter(x=>[0,2,3].includes(x)).length
  return '<section><h2>Attendance forecast</h2><p>Assuming all '+n+' upcoming periods are held, you need to attend at least '+Math.max(0,Math.ceil(db.limit*(a.length+n)/100)-count)+' more periods to reach '+db.limit+'%. Attending every remaining class gives '+(100*(count+n)/(a.length+n)).toFixed(1)+'%.</p></section><br>'
}
