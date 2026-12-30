const menuNames={Overview:'Dashboard',Faculty:'Faculty Management',Academics:'Academic Management',Attendance:'Take Attendance',Records:'Attendance Records',Requests:'Leave & OD',Reports:'Reports & Analytics',Backup:'Backup & Restore'}
const langName=l=>({SANSKIRT:'Sanskrit',KANNADA:'Kannada',HINDI:'Hindi',EX:'EX'}[l]||l||'—')
const registerName=p=>(p.roll?String(p.roll).padStart(2,'0')+' · ':'')+p.reg
const order=(a,b)=>a.g-b.g||(a.roll||999)-(b.roll||999)||a.name.localeCompare(b.name)
const roster=()=>db.people.map((a,i)=>a&&({...a,i})).filter(a=>a&&visible(a)).sort(order)
const sortedIds=r=>Object.keys(r.m).sort((i,j)=>order(db.people[i],db.people[j]))
let languageFilter='',recordMonth='',cardTarget=null
function students(){
  const all=roster(),list=all.filter(a=>!languageFilter||a.language===languageFilter)
  return '<section><div class=row><h2>Students · '+list.length+'</h2><div class=bar>'+search()+'<select aria-label="Language filter" onchange="languageFilter=this.value;render()"><option value="">All languages</option>'+[...new Set(db.people.filter(Boolean).map(p=>p.language).filter(Boolean))].map(x=>'<option value="'+esc(x)+'" '+(languageFilter===x?'selected':'')+'>'+esc(langName(x))+'</option>').join('')+'</select>'+
  (admin()?btn('Import Excel / CSV','importForm()')+btn('+ Student','person()','primary'):'')+'</div></div>'+
  (admin()?'<div class="bar controls">'+btn('Allocate section',"allocateForm('move')")+btn('Auto roll numbers',"allocateForm('number')")+btn('Correct IDs','fixNumbers()')+btn('Graduate',"allocateForm('graduate')")+btn('Export roster','exportRoster()')+'</div>':'')+
  table('Roll|Register no.|Student|Section|Language|Attendance|Status|Actions',list.map(a=>[a.roll||'—',esc(a.reg)+(a.provisional?' '+badge('Provisional',colors[2]):''),btn(esc(a.name),'profileView('+a.i+')'),esc(db.groups[a.g]),esc(langName(a.language)),pct(historyFor(a.i)),a.off?badge(a.graduated?'Graduated':'Inactive',colors[2]):badge('Active'),'<div class=bar>'+btn('Report','studentReport('+a.i+')')+(admin()?btn('Edit','person('+a.i+')')+btn('ID card','studentCard('+a.i+')'):'')+'</div>']))+'</section>'
}
function exportRoster(){
 csvFile('Roster',[['Roll','Register','Name','Class','Language','ID status'],...roster().filter(a=>!languageFilter||a.language===languageFilter).map(a=>[a.roll||'',a.reg,a.name,db.groups[a.g],langName(a.language),a.provisional?'Provisional':'Verified'])])
}
function allocateForm(action){
 let list=roster().filter(a=>!a.off&&(action==='number'||!languageFilter||a.language===languageFilter))
 if(!list.length)return toast('No active students in this selection')
 if(action==='number'&&g<0)return toast('Select one section first')
 if(action==='number')list.sort((a,b)=>a.name.localeCompare(b.name))
 dialog({move:'Allocate section',number:'Renumber active class',graduate:'Graduate students'}[action],
 (action==='move'?select('Destination section','dest',db.groups,g>=0?g:0):'')+
 (action==='number'?'<p>Replace rolls for all '+list.length+' active students in this section in alphabetical order, starting from 1. Existing gaps will be removed.</p>':'<p>Historical registers stay unchanged. '+(action==='graduate'?'Graduation disables student access.':'New rolls follow the last roll in the destination class.')+'</p><label><input type=checkbox onchange="document.querySelectorAll(\'#choices input\').forEach(x=>x.checked=this.checked)">Select all '+list.length+'</label><div id=choices>'+checks(list.map(a=>registerName(a)+' · '+a.name))+'</div>'),()=>{
  const ids=action==='number'?list.map(a=>a.i):Array.from($('choices').querySelectorAll('input:checked'),el=>list[+el.value].i)
  if(!ids.length){alert('Select students first');return false}
  const target=action==='move'?+$('dest').value:g
  if(action==='move'&&ids.some(i=>db.people[i].g===target)){alert('Select students outside the destination class');return false}
  if(!confirm('Update '+ids.length+' students?'))return false
  mutate('allocate',{ids,g:target,action})
 })
}
function fixNumbers(){
 dialog('Verify register numbers','<p>Paste current and verified IDs in two columns, without headers. Separate by comma or tab. Existing login names remain unchanged.</p><textarea id=pairs rows=7 required></textarea>',()=>{
  const pairs=$('pairs').value.trim().split(/\r?\n/).map(s=>s.toUpperCase().split(/[,\t]/).map(v=>v.trim()))
  if(pairs.some(a=>a.length!==2||!a[1]||!db.people.some(p=>p.reg===a[0]))){alert('Check both columns against the existing roster');return false}
  if(!confirm('Mark '+pairs.length+' register numbers verified?'))return false
  mutate('correctIds',{pairs})
 })
}
function facultyPage(){
 const people=db.staff.map((x,i)=>({...x,i})).filter(x=>['Faculty','HOD'].includes(x.role))
 return '<section><div class=row><h2>Faculty & HODs · '+people.length+'</h2><div class=bar>'+search()+btn('+ Add faculty','account()','primary')+'</div></div><p>Assign sections here, then schedule periods in Timetable.</p>'+table('Name|Login|Role|Sections|Status|Manage',people.map(x=>[esc(x.name),esc(x.login),x.role,esc(JSON.parse(x.scope).map(i=>db.groups[i]).join(', ')),x.disabled?'Inactive':'Active','<div class=bar>'+btn('Sections','account('+x.i+')')+btn('Password','passwordForm('+x.i+')')+btn('ID card','staffCard('+x.i+')')+btn(x.disabled?'Enable':'Disable','disable('+x.i+')')+'</div>']))+'</section>'
}
function academics(){
 return '<section><div class=row><h2>Academic setup · '+esc(db.year||'Choose year')+'</h2>'+btn('Setup wizard','wizard()','primary')+'</div><div class="bar controls">'+btn('Add section','addItem(false)')+btn('Add subject','addItem(true)')+btn('Class teacher','mentor()')+btn('Promote class','promote()')+btn('Year rollover','rollover()')+btn('Holidays','holiday()')+btn('Import holiday dates','holidaysForm()')+btn('Annual holidays · '+(db.fixed?'On':'Off'),'annualHolidays()')+btn('Eligibility '+db.limit+'%','limitForm()')+'</div><p>Subjects · '+esc(db.subjects.join(', ')||'Add a subject to begin scheduling')+'</p><p>Holidays · '+esc(db.holidays.join(', ')||'No dates entered')+'</p>'+table('Section|Active students|Faculty assigned|Class teacher',db.groups.map((x,i)=>[esc(x),db.people.filter(a=>!a.off&&a.g===i).length,facultyFor(i).length,esc(db.mentors?.[i]||'—')]))+'</section>'
}
function wizard(){
 dialog('Academic setup',field('Academic year','cy',db.year||'2026-27')+field('Course','cc','BCA')+field('Semester','cs',6,'number','min=1 max=12')+field('Sections separated by commas','cg','A, B, C')+'<label>Subjects, separated by commas<textarea id=cj></textarea></label><p>Matching section and subject names are reused.</p>',()=>mutate('academic',{year:$('cy').value,course:$('cc').value,sem:+$('cs').value,sections:$('cg').value,subjects:$('cj').value.trim()}))
}
function holidaysForm(){
 dialog('Holiday calendar','<p>Paste approved dates in YYYY-MM-DD format or an all-day iCalendar list. New schedules skip these days. Check for campus-specific closures first.</p><textarea rows=7 id=calendarText required></textarea>',()=>{
 let s=$('calendarText').value,days=s.includes('BEGIN:VCALENDAR')?[...s.matchAll(/^DTSTART(?:;VALUE=DATE)?:(\d{4})(\d{2})(\d{2})\s*$/gm)].map(m=>m.slice(1).join('-')):s.trim().split(/[\s,]+/)
 if(!days.length||!confirm('Add '+days.length+' holiday dates?'))return false
 mutate('holidays',{days})
 })
}
function timetable(){
 const first=day(-new Date(date).getUTCDay(),new Date(date)),dates=Array.from({length:7},(_,i)=>day(i,new Date(first)))
 const week=db.sessions.map((r,i)=>({...r,i})).filter(r=>visible(r)&&dates.includes(r.d))
 const cover=db.sessions.map((r,i)=>({...r,i})).filter(r=>visible(r)&&r.cover&&!r.done)
 return '<section><div class=row><div><h2>Weekly timetable</h2><p>Choose a date to view its week. All times are IST.</p></div><div class=bar>'+dateBox()+(manager()?btn('+ Add period','newSession()','primary'):'')+'</div></div>'+
 table('Period|'+dates.map(d=>fmt(d,{weekday:'short',day:'numeric'})).join('|'),[...new Set(week.map(x=>x.p))].sort((a,b)=>a-b).map(p=>['P'+p,...dates.map(d=>isHoliday(d)?'Holiday':week.filter(r=>r.d===d&&r.p===p).map(r=>btn(esc(r.time+' · '+db.subjects[r.s])+'<br>'+esc(db.groups[r.g]+' · '+r.teacher),'openMark('+r.i+')',r.done?'light':'')).join('')||'—')]))+'</section><br>'+
 (cover.length?'<section><h2>Substitution requests</h2>'+table('Date|Section|Requested by|Reason|Action',cover.map(r=>[r.d+' P'+r.p,esc(db.groups[r.g]),esc(r.cover.by),esc(r.cover.reason),manager()?'<div class=bar>'+btn('Assign','managePeriod('+r.i+')')+btn('Decline','declineCover('+r.i+')')+'</div>':'Pending']))+'</section><br>':'')+schedule()
}
function coverForm(i){
 let r=db.sessions[i]
 dialog('Request substitute',field('Reason','coverReason'),()=>mutate('cover',{id:r.id,rev:r.rev,reason:$('coverReason').value}))
}
function declineCover(i){let r=db.sessions[i];mutate('decline',{id:r.id,rev:r.rev})}
function deviceImport(){
 dialog('Import time-clock punches','<p>Use a device CSV with register number and timestamp in IST (YYYY-MM-DD HH:MM). Only same-day matches within 15 minutes before to 45 minutes after the class start are marked present. Other marks remain unchanged. Do not upload fingerprint or face data.</p><input type=file id=punch required accept=".csv">',async()=>{
 const r=db.sessions[edit],k=edit
 try{
 const rows=parseCSV(await $('punch').files[0].text())
 if(edit!==k||db.sessions[k].id!==r.id)return
 const ids=new Set(rows.filter(a=>a.length===2&&a[1].startsWith(r.d)&&/^[0-9-]{10}[ T]\d\d:\d\d(:\d\d)?$/.test(a[1])).filter(a=>{let mins=(Date.parse(a[1].replace(' ','T')+'+05:30')-Date.parse(r.d+'T'+r.time+'+05:30'))/60000;return mins>=-15&&mins<=45}).map(a=>a[0].toUpperCase()))
 const matches=Object.keys(marks).filter(i=>ids.has(db.people[i].reg))
 if(!matches.length)return toast('No matching punches')
 if(confirm('Mark '+matches.length+' matching students present for review?')){matches.forEach(i=>marks[i]=0);stash();render()}
 }catch(e){alert(e.message)}
 })
}
function historyPage(){
 const month=recordMonth||date.slice(0,7),rs=records().filter(r=>r.d.startsWith(month))
 const days=[...new Set(rs.map(r=>r.d))].sort()
 const body=[]
 for(const a of db.people.map((p,i)=>p&&({...p,i})).filter(Boolean).sort(order)){
  let sessions=rs.filter(r=>r.m[a.i]!=null)
  if(!sessions.length)continue
  const v=sessions.map(r=>r.m[a.i])
  body.push([a.reg,a.name,...days.map(d=>sessions.filter(r=>r.d===d).map(r=>['P','A','L','OD','LV'][r.m[a.i]]).join(' ')||'—'),v.filter(x=>[0,2,3].includes(x)).length,v.length,pct(v)])
 }
 const h=['Register','Name',...days.map(d=>d.slice(-2)),'Attended','Held','Rate']
 monthly=[h,...body]
 const edits=rs.flatMap(r=>(r.edits||[]).map(x=>[r.d+' P'+r.p,esc(db.people[x.i]?.reg),labels[x.from],labels[x.to],esc(x.by),esc(x.reason),esc(x.at)]))
 return '<section><div class=row><h2>Monthly consolidated register</h2><div class=bar><input type=month value="'+month+'" onchange="recordMonth=this.value;render()">'+btn('Monthly CSV',"csvFile('Monthly',monthly)")+btn('Print / PDF','print()')+'</div></div><p>'+month+' · '+esc(db.groups[g]||'All sections')+' · Marks in period order. P present, A absent, L late, OD on duty, LV leave.</p>'+table(h.join('|'),body.map(r=>r.map(esc)))+'</section><br><section><h2>Attendance corrections</h2>'+table('Period|Register|Before|After|Editor|Reason|Time UTC',edits)+'</section>'
}
let monthly=[]
function printView(html){
 $('app').innerHTML='<section class=paper><div class=bar>'+btn('Back','render()')+btn('Print / Save PDF','print()','primary')+'</div><br>'+html+'</section>'
}
function studentReport(i){
 let a=db.people[i],rs=records().filter(r=>r.m[i]!=null),v=rs.map(r=>r.m[i])
 printView('<h2>Individual attendance report</h2><p>'+esc(a.name+' · '+registerName(a)+' · '+db.groups[a.g])+'</p><p>'+esc(year||'All academic years')+' · '+v.length+' classes · '+pct(v)+' attendance</p>'+table('Subject|Attended|Conducted|Percentage|Outlook',db.subjects.map((s,j)=>{let t=rs.filter(r=>r.s===j).map(r=>r.m[i]);return t.length?[esc(s),t.filter(x=>[0,2,3].includes(x)).length,t.length,pct(t),eligibility(t)]:null}).filter(Boolean))+'<br>'+table('Date|Period|Subject|Status',rs.map(r=>[r.d,r.p,esc(db.subjects[r.s]),labels[r.m[i]]]))+'<br><br><p>Class teacher _____________________ &nbsp; Head of department _____________________</p>')
}
function studentCard(i){let p=db.people[i];idPrint(p.name,p.reg,db.groups[p.g],p.provisional);portrait(i)}
function staffCard(i){let a=db.staff[i];idPrint(a.name,a.login,a.role,false)}
function idPrint(name,id,group,provisional){
 const grid=qrGrid(id),size=grid.length+8
 let path=''
 grid.forEach((r,y)=>r.forEach((v,x)=>{if(v)path+='M'+x+' '+y+'h1v1h-1Z'}))
 printView('<div class=pass><div id=portrait></div><div class=row><img width=38 src="/crest.webp" alt=""><strong>RNS First Grade College</strong></div><div class=row><div><h2>'+esc(name)+'</h2><p>'+esc(group)+'</p><b>'+esc(id)+'</b></div><svg width=88 viewBox="-4 -4 '+size+' '+size+'"><path d="'+path+'"/></svg></div><small>Attendance card · '+esc(db.year||'')+(provisional?' · PROVISIONAL':'')+'</small></div>')
}
function findAnything(){
 panel('Search RNS Attend','<input id=query type=search placeholder="Name, register, subject, class" style="width:100%"><div id=results></div>')
 $('query').oninput=()=>{
 const q=$('query').value.trim().toLowerCase(),hits=[]
 db.people.forEach((p,i)=>{if(p&&[p.name,p.reg,db.groups[p.g]].join(' ').toLowerCase().includes(q))hits.push(btn(esc(p.name+' · '+p.reg),'jump('+i+')'))})
 db.staff.forEach(x=>{if((x.name+' '+x.login).toLowerCase().includes(q))hits.push('<p>'+esc(x.name+' · '+x.login)+'</p>')})
 db.sessions.forEach((r,i)=>{const line=r.d+' · '+db.groups[r.g]+' · '+db.subjects[r.s]+' P'+r.p;if(line.toLowerCase().includes(q))hits.push(isStu()?'<p>'+esc(line)+'</p>':btn(esc(line),'jumpPeriod('+i+')'))})
 $('results').innerHTML=q?hits.slice(0,30).join('')||'<p>No matches</p>':''
 };$('query').focus()
}
function jump(i){g=-1;$('modal').close();profileView(i)}
function jumpPeriod(i){$('modal').close();date=db.sessions[i].d;openMark(i)}
function isHoliday(d){return db.holidays.includes(d)||db.fixed&&['01-26','08-15','10-02'].includes(d.slice(5))}
function annualHolidays(){
 if(confirm((db.fixed?'Disable':'Enable')+' automatic skips for 26 January, 15 August and 2 October in future schedules? Existing periods are unchanged.'))mutate('holidays',{fixed:!db.fixed,days:[]})
}
function notificationList(){
 let items=[]
 db.sessions.filter(r=>!r.done&&r.d<=day()&&visible(r)).forEach(r=>items.push([r.id,'Pending · '+r.d+' · '+db.groups[r.g]+' P'+r.p]))
 db.requests.forEach(x=>items.push([x.key+x.state,db.people[x.i].name+' · '+labels[x.v]+' · '+x.state]))
 db.sessions.filter(r=>r.cover).forEach(r=>items.push([r.id+r.rev,'Substitute requested · '+db.groups[r.g]+' · '+r.d]))
 if(isStu()){
  let v=historyFor(student)
  if(v.length&&rate(v)<db.limit)items.push(['short'+v.length+pct(v),'Attendance below '+db.limit+'% · '+pct(v)])
  for(const r of records().filter(r=>r.m[student]===1||r.m[student]===2||r.m[student]===4||r.m[student]===5).slice(-30))items.push(['absence'+r.id,labels[r.m[student]]+' · '+r.d+' P'+r.p+' · '+db.subjects[r.s]])
 }
 return items
}
function readIds(){try{return JSON.parse(localStorage.getItem('read:'+db.me.login)||'[]')}catch{return []}}
function unreadCount(){const seen=new Set(readIds());return notificationList().filter(([id])=>!seen.has(id)).length}
function inbox(){
 let list=notificationList(),seen=new Set(readIds())
 return '<section><div class=row><h2>Notifications · '+unreadCount()+' unread</h2>'+btn('Mark all read','markRead()')+btn('View attendance alerts','alerts()')+'</div>'+ (list.map(([id,t])=>'<p class=item>'+(seen.has(id)?'':badge('New')+' ')+esc(t)+'</p>').join('')||'<p>No updates</p>')+'</section>'
}
function markRead(){localStorage.setItem('read:'+db.me.login,JSON.stringify([...new Set([...readIds(),...notificationList().map(x=>x[0])])].slice(-2000)));render()}
function widgets(){
 panel('Dashboard widgets',['Statistics','Charts','Class schedule'].map((t,i)=>'<label><input type=checkbox '+(pref(i)?'checked':'')+' onchange="changeWidget('+i+',this.checked)">'+t+'</label>').join(''))
}
function pref(i){try{return localStorage.getItem('widget:'+db.me.login+i)!=='off'}catch{return true}}
function changeWidget(i,v){localStorage.setItem('widget:'+db.me.login+i,v?'on':'off');render()}
function cloudPage(){
 return '<section><h2>Backup & restore</h2><p>Private cloud snapshots include student and period records. Account passwords, profile pictures and attachments are excluded.</p><div class=bar>'+btn('Back up now','cloudNow()','primary')+btn('Cloud copies','cloudList()')+btn('Download data','backup()')+btn('Previous versions','versions()')+btn('Restore marks','restoreMarks()')+'</div></section>'
}
async function cloudNow(){try{await api('saveCloud');toast('Cloud backup saved')}catch(e){alert(e.message)}}
async function cloudList(){try{let files=await api('archives');panel('Private cloud snapshots','<p>Select a backup to download.</p><div id=files></div>');for(const key of files){let el=document.createElement('button');el.textContent=key.slice(11);el.onclick=async()=>fileSave(key.slice(11),JSON.stringify(await api('archive',{key})));$('files').append(el)}}catch(e){alert(e.message)}}
async function restoreMarks(){
 try{
 const versions=(await api('versions')).map(v=>({...v,r:db.sessions.find(r=>'periods:'+r.id===v.k&&r.done)})).filter(v=>v.r)
 if(!versions.length)return toast('No earlier register versions')
 dialog('Restore a submitted register',select('Period and snapshot time in UTC','restore',versions.map(x=>x.r.d+' · '+db.groups[x.r.g]+' P'+x.r.p+' · '+x.at),0)+field('Reason','restoreWhy'),async()=>{
 let v=versions[+$('restore').value],reason=$('restoreWhy').value
 const old=JSON.parse((await api('snapshot',{k:v.k,version:v.version})).body)
 if(!old.done)return alert('This version was a draft. Choose a submitted version.')
 const count=Object.keys(old.m).filter(k=>old.m[k]!==v.r.m[k]).length
 if(count&&confirm('Restore '+count+' marks to their earlier values?'))mutate('restorePeriod',{id:v.r.id,rev:v.r.rev,version:v.version,reason})
 else if(!count)toast('No changes needed')
 })
 }catch(e){alert(e.message)}
}
function disciplinePage(){
 return '<section><div class=row><h2>Discipline summaries</h2>'+(admin()?btn('Import cases','discipline()'):'')+'</div>'+table('Student|Register|Class|Cases',roster().filter(p=>db.discipline[p.reg]?.length).map(p=>[btn(esc(p.name),'profileView('+p.i+')'),esc(p.reg),esc(db.groups[p.g]),db.discipline[p.reg].length]))+'</section>'
}
async function portrait(i){
 const box=$('portrait')
 if(!box)return
 try{
  const record=await api('portrait',{i})
  if(record?.body)box.innerHTML='<img class=headshot src="'+esc(record.body)+'" alt="Profile photo">'
 }catch{}
}
async function attachPhoto(i,el){
 try{
  const photo=await jpeg(el.files[0],200)
  if(photo){await api('portrait',{i,photo});await portrait(i)}
 }catch(e){alert(e.message)}
}
const paths={Faculty:'M2 21v-3a5 5 0 015-5h4a5 5 0 015 5v3M12 7a4 4 0 11-8 0 4 4 0 018 0M17 5h5v12h-3',Academics:'M2 8l10-5 10 5-10 5zM6 10v7q6 5 12 0v-7M22 8v8',Timetable:'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 14h2m4 0h2M8 17h2',Calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15l3 3 5-5',Records:'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4',Discipline:'M12 2l8 3v7q-1 7-8 10-7-3-8-10V5zM9 12l2 2 4-5',Notifications:'M5 15V9a7 7 0 0114 0v6l2 2H3zM10 20q2 3 4 0',Backup:'M6 17a5 5 0 010-10 7 7 0 0113 2 4 4 0 01-1 8M12 21V11m-4 4 4-4 4 4',Settings:'M3 6h5m4 0h9M3 18h9m4 0h5M8 3h4v6H8zM12 15h4v6h-4z'}
Object.assign(icons,paths)
