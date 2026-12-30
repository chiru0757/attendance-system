// RNS Attend 5 · account controls
function mailReset(){
  dialog('Forgot password',field('Username','mailUser',$('user').value)+'<p>A code can only go to an email verified in your account. You can also use your saved recovery code.</p>',async()=>{
    const login=$('mailUser').value
    try{await api('emailStart',{login});finishMail(login)}catch(e){alert(e.message)}
  })
}
function finishMail(login){
  dialog(login?'Reset password':'Verify email','<p>If eligible, your email will receive a code valid for 10 minutes. Allow a minute before requesting another.</p>'+
    field('8-digit email code','mailPin','','text','inputmode=numeric pattern="[0-9]{8}" autocomplete=one-time-code')+
    (login?field('New password · 12+ characters','mailPw','','password','minlength=12 autocomplete=new-password'):''),async()=>{
      try{
        const pin=$('mailPin').value
        await api(login?'emailFinish':'verifyFinish',login?{login,pin,password:$('mailPw').value}:{pin})
        toast(login?'Password saved. Sign in now.':'Recovery email verified.')
      }catch(e){alert(e.message);finishMail(login)}
    })
}
function verifyAddress(){
  $('modal').close()
  dialog('Recovery email',field('Email address','mailTo','','email')+field('Current password','mailCurrent','','password'),async()=>{
    try{await api('verifyStart',{current:$('mailCurrent').value,email:$('mailTo').value});finishMail()}catch(e){alert(e.message)}
  })
}
let activeSessions=[]
async function devices(){
  try{
    const data=await api('devices'),when=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})
    activeSessions=data.active
    panel('Sign-in & security','<h3>Recovery email</h3>'+(data.mailReady?btn(data.verified?'Change verified email':'Verify email','verifyAddress()'):'<p>Email delivery is not configured. Save a one-time recovery code in My account.</p>')+
      '<h3>My recent sign-ins</h3><p>One active session per account. This session ends '+when(data.expires)+' IST.</p>'+
      table('Date and time · IST|Browser and platform',data.events.map(e=>[when(e.at),esc(e.device)]))+
      (admin()?'<h3>Active sessions</h3>'+table('Account|Device|Expires · IST|Access',data.active.map((x,i)=>[esc(x.login),esc(x.device||'Unknown'),when(x.expires),x.login===db.me.login?'This device':btn('Sign out','revokeSession('+i+')')])):''))
  }catch(e){alert(e.message)}
}
async function revokeSession(i){
  const {login,expires}=activeSessions[i]
  if(confirm('Sign out '+login+'?'))try{await api('revoke',{login,expires});await devices()}catch(e){alert(e.message)}
}
function rollover(){
  const next=Number(db.year?.slice(0,4))||new Date().getFullYear()
  dialog('Start a new academic year',field('New year','newYear',(next+1)+'-'+String(next+2).slice(-2))+
    '<p>Choose destinations for active students. Earlier registers stay in the year filter. Assignments stay with sections. Review the timetable before scheduling.</p>'+
    db.groups.map((x,i)=>'<label>'+esc(x)+' · '+db.people.filter(a=>a&&!a.off&&a.g===i).length+' active<select id="dest'+i+'"><option value="-1">Keep current section</option>'+opts(db.groups.map((v,j)=>i===j?null:v),-1)+'</select></label>').join(''),()=>{
      const moves=db.groups.map((_,from)=>({from,to:+$('dest'+from).value})).filter(m=>m.to>=0)
      const target=$('newYear').value
      if(!confirm('Start '+target+'?\n'+(moves.map(m=>db.groups[m.from]+' → '+db.groups[m.to]).join('\n')||'Keep all students in their sections.')))return false
      mutate('rollover',{year:target,moves})
    })
}
function comparison(list){
  if(!list.length)return ''
  function group(key){
    const map=new Map()
    for(const r of list){
      const k=key(r)
      if(!map.has(k))map.set(k,{v:[],n:0})
      const t=map.get(k);t.v.push(...values(r));t.n++
    }
    return [...map].sort(([a],[b])=>a.localeCompare(b))
  }
  const bars=rows=>rows.map(([name,{v,n}])=>'<div class=metric><div class=row><b>'+esc(name)+'</b><span>'+n+' periods · '+pct(v)+'</span></div><div class=track><i style="width:'+rate(v)+'%;background:'+(rate(v)<db.limit?'#c34747':'#008474')+'"></i></div></div>').join('')
  const months=group(r=>r.d.slice(0,7)).slice(-12).map(([key,x])=>[fmt(key+'-01',{month:'short',year:'numeric'}),x])
  return '<div class=compare><section><h2>Monthly attendance</h2><small>Up to 12 months with submitted periods</small>'+bars(months)+'</section>'+
    (isStu()?'<section><h2>By subject</h2>'+bars(group(r=>db.subjects[r.s]))+'</section>':
    '<section><h2>By section</h2>'+bars(group(r=>db.groups[r.g]))+'</section><section><h2>By faculty</h2><small>Student attendance in submitted classes</small>'+bars(group(r=>r.teacher))+'</section>')+'</div>'
}
function todayClasses(){
  const time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})
  const list=db.sessions.filter(r=>r.d===day()&&visible(r)).sort((a,b)=>a.time.localeCompare(b.time))
  const current=list.filter(r=>r.time<=time).at(-1)?.time
  const pending=list.filter(r=>!r.done&&!r.locked)
  const slot=pending.find(r=>r.time===current)?.time||pending.find(r=>r.time>time)?.time||pending.at(-1)?.time
  return {time,slot,current,rows:pending.filter(r=>r.time===slot)}
}
function periodCard(){
  const {time,slot,current,rows}=todayClasses()
  if(!rows.length)return ''
  const label=slot>time?'Next class':slot===current?'Latest scheduled period':'Earlier period awaiting submission'
  return '<div class=periodCard><small>'+label+' · '+esc(slot)+' IST</small>'+rows.map(r=>'<div class=row><b>'+esc(db.groups[r.g]+' · '+db.subjects[r.s])+' · P'+r.p+'</b>'+
    (isStu()?(r.scanned?'Scan received':'Awaiting submission'):btn('Open register','openMark('+db.sessions.indexOf(r)+')'))+'</div>').join('')+'</div>'
}
function riskCard(){
  const students=new Map()
  for(const r of records())if(r.d<=date)for(const [i,v] of Object.entries(r.m)){
    if(!db.people[i]||db.people[i].off)continue
    if(!students.has(i))students.set(i,[])
    students.get(i).push(v)
  }
  const risks=[...students].filter(([,v])=>rate(v)<db.limit).sort((a,b)=>rate(a[1])-rate(b[1]))
  if(!risks.length)return ''
  return '<section class=risks><div class=row><h2>'+(isStu()?'Your attendance':risks.length+' below '+db.limit+'%')+'</h2>'+btn('View report','riskReport()')+'</div>'+
    risks.slice(0,4).map(([i,v])=>'<div class=row><b>'+esc(db.people[i].name)+'</b><div class=bar>'+badge(pct(v),'#b32635')+eligibility(v)+'</div></div>').join('')+'</section>'
}
function riskReport(){short=true;page='Reports';subject=-1;start='';edit=-1;render();scrollTo(0,0)}

// Queue only marks from explicitly saved registers in this signed-in tab.
let syncing=false
function pendingMarks(){
  if(!db?.me||typeof sessionStorage==='undefined')return []
  return Object.keys(sessionStorage).filter(k=>k.startsWith('rns:'+db.me.login+':')).map(k=>JSON.parse(sessionStorage.getItem(k))).filter(x=>x?.queued)
}
function queueBar(){
  const count=pendingMarks().length
  return (count||typeof navigator!=='undefined'&&navigator.onLine===false)?'<div class="row queue" role=status><div><b>'+(count?count+' waiting to sync':'Offline')+'</b><small>Keep this tab open until saved.</small></div>'+(count?btn('Review changes','queueList()'):'')+'</div>':''
}
function queueList(){
  panel('Changes in this tab','<p>Retry sends saved marks only if the server version still matches. For conflicts, compare the two versions before entering corrections.</p>'+
    pendingMarks().map((x,i)=>'<div class="row item"><b>'+esc(x.label)+'</b>'+btn('Compare','compareQueue('+i+')')+btn('Discard','dropQueue('+i+')')+'</div>').join('')+btn('Retry sync',"$('modal').close();sync(true)",'primary'))
}
function compareQueue(i){
  const x=pendingMarks()[i],r=rawSessions.find(r=>r.id===x.id)
  panel('Compare marks',btn('Back','queueList()')+(r?table('Student|In tab|Last loaded',Object.entries(x.m).filter(([j,v])=>v!==r.m[j]).map(([j,v])=>[esc(db.people[j]?.name||'Unavailable'),labels[v],labels[r.m[j]]||'—'])):'<p>This register is no longer available.</p>'))
}
function dropQueue(i){
  const x=pendingMarks()[i]
  if(confirm('Discard unsynced marks for '+x.label+'?')){sessionStorage.removeItem(draftKey(x));$('modal').close();render()}
}
async function sendMarks(r,done,reason){
  const data={id:r.id,rev:r.rev,m:{...marks},done,reason}
  try{
    await api('mark',data)
    sessionStorage.removeItem(draftKey(r))
    await refresh();toast(done?'Attendance submitted':'Draft saved')
  }catch(e){
    if((e instanceof TypeError||e.message.includes('timed out'))&&!r.done){
      try{sessionStorage.setItem(draftKey(r),JSON.stringify({...data,queued:true,label:r.d+' · '+db.groups[r.g]+' P'+r.p}))}
      catch{alert('Storage unavailable. Keep the register open and retry online.');return}
      edit=-1;render();toast('Saved in this tab. Keep open for automatic sync.')
    }else alert(e.message)
  }
}
async function sync(manual=false){
  if(edit>=0||!db?.me||syncing||!pendingMarks().length)return
  syncing=true
  let saved=0,problem=''
  try{
    for(const x of pendingMarks()){
      if(x.conflict&&!manual)continue
      const key=draftKey(x)
      try{
        await api('mark',{...x,expectedLogin:db.me.login})
        sessionStorage.removeItem(key);saved++
      }catch(e){
        problem=e.message
        if(e.status===409||e.status===403)sessionStorage.setItem(key,JSON.stringify({...x,conflict:true}))
        if(!e.status||e.status===401)break
      }
    }
    if(edit<0&&(saved||problem&&navigator.onLine)&&!$('modal').open)await refresh()
    if(problem)toast('Review pending changes. '+problem)
    else if(saved)toast(saved+' register(s) synced.')
  }finally{syncing=false}
}
function securityIntro(){
  return '<section class="row tools"><div><h2>Account security</h2><small>Review signed-in devices and manage recovery.</small></div>'+btn('Sign-in history & email','devices()')+'</section>'
}

// Read only the first worksheet's two text columns. Never execute formulas.
async function rosterWorkbook(file){
  if(file.size>5000000)throw Error('Choose a workbook under 5 MB.')
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer)
  const u16=p=>view.getUint16(p,true),u32=p=>view.getUint32(p,true)
  const decode=a=>new TextDecoder().decode(a)
  let end=bytes.length-22
  while(end>=0&&u32(end)!==0x06054b50)end--
  if(end<0)throw Error('Choose an unencrypted XLSX file.')
  const entries=new Map()
  for(let i=0,p=u32(end+16);i<u16(end+10);i++){
    if(u32(p)!==0x02014b50)throw Error('Invalid file directory.')
    entries.set(decode(bytes.slice(p+46,p+46+u16(p+28))),p)
    p+=46+u16(p+28)+u16(p+30)+u16(p+32)
  }
  async function xml(name){
    const p=entries.get(name)
    if(p===undefined)throw Error('Missing workbook data. Export two columns as CSV.')
    const local=u32(p+42),start=local+30+u16(local+26)+u16(local+28)
    const data=bytes.slice(start,start+u32(p+20))
    let stream=new Blob([data]).stream()
    if(u16(p+10)===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))
    else if(u16(p+10)!==0)throw Error('Unsupported workbook format.')
    let size=0
    const reader=stream.getReader(),chunks=[]
    while(true){
      const {value,done}=await reader.read()
      if(done)break
      if((size+=value.length)>6000000){await reader.cancel();throw Error('Sheet too large. Split into smaller lists.')}
      chunks.push(value)
    }
    const text=await new Blob(chunks).text()
    if(/<!DOCTYPE/i.test(text))throw Error('Invalid workbook XML.')
    const doc=new DOMParser().parseFromString(text,'application/xml')
    if(doc.querySelector('parsererror'))throw Error('Unreadable worksheet.')
    return doc
  }
  const all=(x,t)=>Array.from(x.getElementsByTagNameNS('*',t))
  const fullText=x=>all(x,'t').map(t=>t.textContent).join('')
  const strings=entries.has('xl/sharedStrings.xml')?all(await xml('xl/sharedStrings.xml'),'si').map(fullText):[]
  const sheet=all(await xml('xl/workbook.xml'),'sheet')[0]
  const rel=all(await xml('xl/_rels/workbook.xml.rels'),'Relationship').find(x=>x.getAttribute('Id')===sheet.getAttribute('r:id'))
  const target=rel.getAttribute('Target')
  const doc=await xml(target.startsWith('/')?target.slice(1):'xl/'+target)
  return all(doc,'row').map(row=>{
    const fields=['','']
    for(const cell of all(row,'c')){
      const pos=cell.getAttribute('r').match(/^([AB])\d+$/)
      if(!pos)continue
      if(all(cell,'f').length)throw Error('Paste values instead of formulas in columns A and B.')
      const v=all(cell,'v')[0]?.textContent||'',type=cell.getAttribute('t')
      fields[pos[1]==='A'?0:1]=(type==='s'?strings[Number(v)]||'':type==='inlineStr'?fullText(cell):v).replace(/[\r\n\t]/g,' ').trim()
    }
    return fields.join('\t')
  }).filter(row=>row.trim()).join('\n')
}
let installEvent
if(typeof window!=='undefined')window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e})
async function installApp(){
  if(installEvent){await installEvent.prompt();installEvent=null}
  else panel('Install RNS Attend','<p>In Chrome, open the browser menu and choose Install app or Add to Home screen. On iPhone, use Safari → Share → Add to Home Screen.</p>')
}
