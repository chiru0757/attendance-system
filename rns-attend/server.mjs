// Cloudflare Worker. The web build embeds html and the service worker.
const uuid=()=>crypto.randomUUID()
const json=(data,cookie)=>Response.json(data,{headers:{'cache-control':'no-store',...(cookie?{'set-cookie':cookie}:{})}})
const check=(ok,msg='Access denied',status=403)=>{if(!ok)throw new Response(msg,{status})}
const valid=(ok,msg='Check the submitted fields')=>check(ok,msg,400)
const clean=(s,n=90)=>{valid(typeof s==='string'&&s.trim()&&s.length<=n);return s.trim()}
const iso=n=>new Date(n+19800000).toISOString().slice(0,10)
const date=d=>{valid(/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&iso(Date.parse(d))===d);return d}
const cookie=(v,ttl=28800)=>'__Host-rns='+v+'; Secure; Path=/; HttpOnly; SameSite=Lax; Max-Age='+ttl
async function digest(password,salt){
  valid(typeof password==='string'&&password.length>=12&&password.length<=128,'Use a password with 12–128 characters')
  const bytes=new TextEncoder()
  const k=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits'])
  const raw=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes.encode(salt),iterations:100000},k,256)
  return btoa(String.fromCharCode(...new Uint8Array(raw)))
}
const fingerprint=async value=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))))
const schema=[

'CREATE TABLE IF NOT EXISTS staff_accounts (login TEXT PRIMARY KEY, name TEXT, role TEXT, scope TEXT, salt TEXT, hash TEXT, token TEXT, expires INTEGER, disabled INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, retry INTEGER DEFAULT 0)',
"CREATE UNIQUE INDEX IF NOT EXISTS singleton ON staff_accounts(role) WHERE role='Super Admin'",
'CREATE TABLE IF NOT EXISTS college (id INTEGER PRIMARY KEY, rev INTEGER, body TEXT)',
'CREATE TABLE IF NOT EXISTS periods (id TEXT PRIMARY KEY, g INTEGER, d TEXT, p INTEGER, teacher TEXT, rev INTEGER, body TEXT, UNIQUE(g,d,p))',
'CREATE TABLE IF NOT EXISTS recovery(login TEXT PRIMARY KEY, code TEXT UNIQUE)',
'CREATE TABLE IF NOT EXISTS media(key TEXT PRIMARY KEY, body TEXT)',
'CREATE TABLE IF NOT EXISTS cases(reg TEXT PRIMARY KEY, body TEXT)',
'CREATE TABLE IF NOT EXISTS codes(id TEXT PRIMARY KEY, code TEXT UNIQUE, expires INTEGER)',
'CREATE TABLE IF NOT EXISTS scans(id TEXT, student INTEGER, PRIMARY KEY(id,student))',
'CREATE TABLE IF NOT EXISTS snapshots(k TEXT, version INTEGER, at TEXT, body TEXT, PRIMARY KEY(k,version))',
'CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, detail TEXT)',
'CREATE TABLE IF NOT EXISTS verified_mail(login TEXT PRIMARY KEY,email TEXT)',
'CREATE TABLE IF NOT EXISTS challenges(login TEXT,purpose TEXT,email TEXT,proof TEXT,until_ms INTEGER,tries INTEGER,PRIMARY KEY(login,purpose))',
'CREATE TABLE IF NOT EXISTS signin_events(login TEXT,at TEXT,device TEXT)'
]
const triggers=['college','periods'].flatMap(table=>['UPDATE','DELETE'].map(action=>
  `CREATE TRIGGER IF NOT EXISTS snapshot_${table}_${action} BEFORE ${action} ON ${table}
   BEGIN INSERT OR IGNORE INTO snapshots VALUES('${table}:'||OLD.id,OLD.rev,datetime('now'),OLD.body); END`))
const empty={groups:[],subjects:[],people:[],holidays:[],limit:75}
async function api(req,env){
  check(req.method==='POST'&&req.headers.get('content-type')==='application/json')
  valid(Number(req.headers.get('content-length')||0)<1000000,'Request too large')
  const b=await req.json(), now=Date.now(),db=env.DB;let op=b.op
  const sql=(s,...args)=>args.length?db.prepare(s).bind(...args):db.prepare(s)
  const rows=async(...args)=>(await sql(...args).all()).results
  if(op==='load'){
    await sql(schema[0]).run()
    await db.batch(schema.slice(1).map(s=>sql(s)))
    await db.batch(triggers.map(t=>sql(t)))
    await sql('INSERT OR IGNORE INTO college VALUES(1,0,?)',JSON.stringify(empty)).run()
  }
  const audit=(actor,detail)=>sql('INSERT INTO history(at,actor,detail) VALUES(?,?,?)',new Date().toISOString(),actor,detail)
  const login=()=>{let v=clean(b.login,64).toLowerCase();valid(/^[a-z0-9._@-]+$/.test(v),'Use a valid username');return v}
  async function create(role,scope){
    let salt=uuid(),hash=await digest(b.password,salt)
    let result=await sql('INSERT OR IGNORE INTO staff_accounts(login,name,role,scope,salt,hash) VALUES(?,?,?,?,?,?)',login(),clean(b.name),role,JSON.stringify(scope),salt,hash).run()
    valid(result.meta.changes,'Account already exists')
  }
  if(op==='setup'){
    check(!await sql('SELECT 1 FROM staff_accounts LIMIT 1').first(),'Already configured',400)
    check(env.SETUP_KEY&&b.key===env.SETUP_KEY,'Invalid setup key')
    await create('Super Admin',[])
    return json({ok:true})
  }
  const mailReady=!!(env.RESEND_API_KEY&&env.RECOVERY_FROM)
  async function issueMail(user,email,purpose){
    const pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0')
    const proof=await fingerprint([env.RESEND_API_KEY,user.login,user.salt,purpose,pin].join('|'))
    const issued=await sql(`INSERT INTO challenges VALUES(?,?,?,?,?,0)
      ON CONFLICT(login,purpose) DO UPDATE SET email=excluded.email,proof=excluded.proof,until_ms=excluded.until_ms,tries=0
      WHERE challenges.until_ms<=?`,user.login,purpose,email,proof,now+600000,now+540000).run()
    if(!issued.meta.changes){check(purpose!=='verify','Wait a minute before requesting a new code.');return}
    try{
      const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({from:env.RECOVERY_FROM,to:[email],subject:'RNS Attend · '+(purpose==='verify'?'Verify email':'Password reset'),
        text:'Your one-time code is '+pin+'. It expires in 10 minutes. Do not share it. If you did not request it, ignore this email.'})})
      if(!result.ok)throw Error()
    }catch{
      await sql('DELETE FROM challenges WHERE proof=?',proof).run()
      check(false,'Email delivery unavailable. Use your recovery code.',503)
    }
  }
  async function verifyMail(user,purpose){
    const proof=await fingerprint([env.RESEND_API_KEY,user.login,user.salt,purpose,clean(b.pin,8)].join('|'))
    const attempt=await sql('UPDATE challenges SET tries=tries+1 WHERE login=? AND purpose=? AND until_ms>? AND tries<5',user.login,purpose,now).run()
    check(attempt.meta.changes&&await sql('SELECT 1 FROM challenges WHERE login=? AND purpose=? AND proof=?',user.login,purpose,proof).first(),'Invalid or expired code')
    return proof
  }
  if(['emailStart','emailFinish','verifyStart','verifyFinish','devices'].includes(op)){
    await db.batch(schema.slice(-3).map(s=>sql(s)))
  }
  if(op==='emailStart'||op==='emailFinish'){
    check(mailReady,'Email delivery is not configured. Use Activate account or reset password.',503)
    const user=await sql('SELECT a.login,a.salt,e.email FROM staff_accounts a JOIN verified_mail e ON a.login=e.login WHERE a.login=? AND a.disabled=0',login()).first()
    if(op==='emailStart'){
      if(user)await issueMail(user,user.email,'reset')
      return json({})
    }
    check(user,'Invalid or expired code')
    const proof=await verifyMail(user,'reset')
    const salt=uuid(),hash=await digest(b.password,salt)
    const res=await db.batch([
      sql("UPDATE staff_accounts SET salt=?,hash=?,token=NULL,failed=0,retry=0 WHERE login=? AND salt=? AND disabled=0 AND EXISTS(SELECT 1 FROM challenges WHERE login=? AND proof=? AND until_ms>?)",salt,hash,user.login,user.salt,user.login,proof,Date.now()),
      sql('DELETE FROM challenges WHERE login=? AND EXISTS(SELECT 1 FROM staff_accounts WHERE login=? AND salt=?)',user.login,user.login,salt),
      sql('DELETE FROM recovery WHERE login=? AND EXISTS(SELECT 1 FROM staff_accounts WHERE login=? AND salt=?)',user.login,user.login,salt)])
    check(res[0].meta.changes,'Invalid or expired code')
    await audit(user.login,'Password reset by verified email').run()
    return json({})
  }
  if(op==='recover'){
    const code=await fingerprint(clean(b.code,90))
    const target=await sql('SELECT login FROM recovery WHERE login=? AND code=?',login(),code).first()
    check(target,'Invalid or expired recovery code')
    const salt=uuid(),hash=await digest(b.password,salt)
    const results=await db.batch([sql('UPDATE staff_accounts SET salt=?,hash=?,failed=0,retry=0,token=NULL WHERE login=? AND EXISTS(SELECT 1 FROM recovery WHERE login=? AND code=?)',salt,hash,login(),login(),code),
      sql('DELETE FROM recovery WHERE login=? AND code=?',login(),code),audit(login(),'Recovery code used')])
    check(results[0].meta.changes)
    return json({})
  }
  if(op==='login'){
    const u=await sql('SELECT * FROM staff_accounts WHERE login=?',login()).first()
    check(!u||u.retry<=now,'Too many attempts. Try again in 10 minutes.',429)
    let h=await digest(b.password,u?.salt||uuid())
    if(!u||u.disabled||u.hash!==h){
      if(u)await sql('UPDATE staff_accounts SET failed=(failed+1)%6,retry=CASE WHEN failed>=5 THEN ? ELSE 0 END WHERE login=?',now+600000,u.login).run()
      check(false,'Invalid login or inactive account',401)
    }
    if(b.portal)check(({admin:['Super Admin','HOD'],faculty:['Faculty'],student:['Student'],parent:['Parent']})[b.portal]?.includes(u.role),'Choose the correct portal for your account')
    const token=uuid()
    await sql(schema.at(-1)).run()
    const ua=req.headers.get('user-agent')||''
    const device=(/Edg/.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Browser')+' · '+(ua.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/)?.[0]||'Unknown')
    const signed=await db.batch([sql('UPDATE staff_accounts SET token=?, expires=?, failed=0,retry=0 WHERE login=? AND hash=?',token,now+28800000,u.login,h),audit(u.login,'Signed in'),
      sql('INSERT INTO signin_events VALUES(?,?,?)',u.login,new Date().toISOString(),device),
      sql('DELETE FROM signin_events WHERE login=? AND rowid NOT IN (SELECT rowid FROM signin_events WHERE login=? ORDER BY rowid DESC LIMIT 12)',u.login,u.login)])
    check(signed[0].meta.changes)
    return json({ok:true},cookie(token))
  }
  const token=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-rns=([^;]+)/)?.[1]
  const u=token&&await sql('SELECT * FROM staff_accounts WHERE token=? AND expires>? AND disabled=0',token,now).first()
  if(!u&&op==='load')return json({setup:!(await sql('SELECT 1 FROM staff_accounts LIMIT 1').first()),key:true})
  check(u,'Please sign in again',401)
  const actor=u.login,admin=u.role==='Super Admin',manager=admin||u.role==='HOD',student=u.role==='Student'||u.role==='Parent',scope=JSON.parse(u.scope)
  const log=detail=>audit(actor,detail)
  if(op==='devices'){
    const events=await rows('SELECT at,device FROM signin_events WHERE login=? ORDER BY rowid DESC LIMIT 12',actor)
    const active=admin?await rows('SELECT login,name,expires,(SELECT device FROM signin_events WHERE login=a.login ORDER BY rowid DESC LIMIT 1) AS device FROM staff_accounts a WHERE token IS NOT NULL AND expires>? AND disabled=0',now):[]
    return json({events,active,expires:u.expires,mailReady,verified:!!await sql('SELECT 1 FROM verified_mail WHERE login=?',actor).first()})
  }
  if(op==='revoke'){
    check(admin&&login()!==actor)
    await db.batch([sql('UPDATE staff_accounts SET token=NULL WHERE login=? AND expires=?',login(),b.expires),log('Ended session for '+login())])
    return json({})
  }
  if(op==='verifyStart'){
    check(mailReady&&await digest(b.current,u.salt)===u.hash,'Check your password or email configuration')
    const email=clean(b.email,150).toLowerCase()
    valid(/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email),'Check your email address')
    await issueMail(u,email,'verify')
    return json({})
  }
  if(op==='verifyFinish'){
    check(mailReady)
    const proof=await verifyMail(u,'verify')
    const res=await db.batch([
      sql("INSERT OR REPLACE INTO verified_mail SELECT login,email FROM challenges WHERE login=? AND purpose='verify' AND proof=? AND until_ms>? AND EXISTS(SELECT 1 FROM staff_accounts WHERE login=? AND token=?)",actor,proof,now,actor,token),
      sql('DELETE FROM challenges WHERE login=? AND EXISTS(SELECT 1 FROM challenges WHERE proof=?)',actor,proof)])
    check(res[0].meta.changes)
    await log('Verified recovery email').run()
    return json({})
  }
  if(op==='logout'){await sql('UPDATE staff_accounts SET token=NULL WHERE login=?',actor).run();return json({},cookie('',0))}
  if(op==='stamp')return json(await sql('SELECT MAX(id) AS stamp FROM history').first())
  if(op==='recovery'){
    check(await digest(b.current,u.salt)===u.hash,'Incorrect password')
    const code=uuid()
    await sql('INSERT OR REPLACE INTO recovery VALUES(?,?)',actor,await fingerprint(code)).run()
    return json({code})
  }
  if(op==='photo'){
    valid(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(b.data)&&b.data.length<150000)
    await sql('INSERT OR REPLACE INTO media VALUES(?,?)','photo:'+actor,b.data).run()
    return json({})
  }
  const meta=await sql('SELECT * FROM college WHERE id=1').first()
  const data=JSON.parse(meta.body),{groups,subjects,people,holidays}=data
  if(student)check(people[scope[0]]&&!people[scope[0]].off,'Account inactive',401)
  const allowed=g=>admin||(student?people[scope[0]].g===g:scope.includes(g))
  const canRead=r=>admin||(student?Object.hasOwn(r.m,scope[0]):allowed(r.g)&&(manager||r.teacher===actor))
  const deadline=r=>Date.parse(r.d+'T'+r.time+':00+05:30')+(data.lockHours||0)*3600000
  const late=r=>!!data.lockHours&&deadline(r)<now
  const unpack=row=>({...JSON.parse(row.body),rev:row.rev})
  const faculty=async()=>rows("SELECT login,name,scope FROM staff_accounts WHERE role='Faculty' AND disabled=0")
  if(op==='load'){
    const sessions=[],seen=new Set()
    const stamp=(await sql('SELECT MAX(id) AS n FROM history').first()).n
    const photo=(await sql('SELECT body FROM media WHERE key=?','photo:'+actor).first())?.body
    const discipline=manager?Object.fromEntries((await rows('SELECT * FROM cases')).filter(x=>people.some(a=>a.reg===x.reg&&allowed(a.g))).map(x=>[x.reg,JSON.parse(x.body)])):{}
    const scans=student?new Set((await rows('SELECT id FROM scans WHERE student=?',scope[0])).map(x=>x.id)):new Set()
    let query='SELECT body,rev FROM periods',args=[]
    if(!admin&&!student){query+=' WHERE g IN (SELECT value FROM json_each(?))';args.push(u.scope);if(!manager){query+=' AND teacher=?';args.push(actor)}}
    for(const row of await rows(query+' ORDER BY d,p',...args)){
      const r=unpack(row)
      if(!canRead(r))continue
      if(student){delete r.cover;delete r.edits}
      if(student)r.m=r.done?{[scope[0]]:r.m[scope[0]]}:{}
      else Object.keys(r.m).forEach(k=>seen.add(+k))
      r.requests=r.requests.filter(x=>manager||(student?x.i===scope[0]:x.by===actor))
      r.locked=late(r)&&!manager&&!r.done
      if(student)r.scanned=scans.has(r.id)
      sessions.push(r)
    }
    const staff=admin?await rows('SELECT login,name,role,scope,disabled FROM staff_accounts ORDER BY name'):manager?(await faculty()).filter(x=>JSON.parse(x.scope).some(allowed)):[]
    const history=admin?await rows('SELECT at,actor,detail FROM history ORDER BY id DESC LIMIT 200'):[]
    return json({...data,stamp,photo,discipline,people:people.map((a,i)=>student?(i===scope[0]?a:null):allowed(a.g)||seen.has(i)?a:null),
      groups:groups.map((x,i)=>allowed(i)||sessions.some(r=>r.g===i)?x:null),sessions,staff,rev:meta.rev,
      me:{name:u.name,login:actor,role:u.role,scope},log:history.map(x=>[x.at,x.actor,x.detail])})
  }
  if(op==='portrait'){
    check(Number.isInteger(b.i)&&people[b.i]&&(student?scope[0]===b.i:allowed(people[b.i].g)))
    const key='student:'+b.i
    if(b.photo){
      check(admin)
      valid(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(b.photo)&&b.photo.length<150000)
      await sql('INSERT OR REPLACE INTO media VALUES(?,?)',key,b.photo).run()
    }
    return json(await sql('SELECT body FROM media WHERE key=?',key).first()||{})
  }
  if(op==='archives'||op==='archive'||op==='saveCloud'){
    check(admin);check(env.BUCKET,'Cloud storage is unavailable',503)
    if(op==='saveCloud')return json({key:await archive(env,true)})
    if(op==='archives'){
      const list=await env.BUCKET.list({prefix:'attendance/'})
      return json(list.objects.map(o=>o.key).sort().reverse())
    }
    const key=clean(b.key,140)
    check(key.startsWith('attendance/'))
    const item=await env.BUCKET.get(key)
    valid(item,'Backup unavailable')
    return json(await item.json())
  }
  if(op==='restorePeriod'){
    check(admin)
    const id=clean(b.id),stored=await sql('SELECT * FROM snapshots WHERE k=? AND version=?','periods:'+id,b.version).first()
    const current=await sql('SELECT * FROM periods WHERE id=?',id).first()
    valid(stored&&current,'Only an existing submitted register can be restored')
    const earlier=JSON.parse(stored.body),present=unpack(current)
    valid(earlier.done&&present.done&&Object.keys(earlier.m).join()===Object.keys(present.m).join(),'Matching submitted rosters required')
    b.op='mark';b.m=earlier.m;b.done=true;b.reason='Restore v'+b.version+' '+clean(b.reason,150)
    op='mark'
  }
  if(op==='bulk'){
    check(admin)
    valid(Array.isArray(b.items)&&b.items.length>0&&b.items.length<=35)
    const entries=[]
    for(const i of b.items){
      valid(Number.isInteger(i)&&people[i]&&!people[i].off&&!people[i].pending)
      const name=people[i].name, user=people[i].reg.toLowerCase(),code=uuid()
      valid(/^[a-z0-9._@-]+$/.test(user),'Use valid register numbers for bulk accounts')
      entries.push({name,user,code,i,hash:await fingerprint(code)})
    }
    try{
      await db.batch([...entries.flatMap(x=>[
        sql("INSERT INTO staff_accounts(login,name,role,scope,salt,hash) VALUES(?,?,'Student',?,?,?)",x.user,x.name,JSON.stringify([x.i]),uuid(),'pending'),
        sql('INSERT INTO recovery VALUES(?,?)',x.user,x.hash)
      ]),log('Created '+entries.length+' student accounts')])
    }catch{check(false,'Check for duplicate accounts and retry',409)}
    return json({accounts:entries.map(x=>[x.user,x.name,x.code])})
  }
  if(op==='discipline'){
    check(admin)
    valid(Array.isArray(b.items)&&b.items.length>0&&b.items.length<=80)
    const commands=b.items.map(item=>{
      valid(people.some(a=>a.reg===item.reg)&&Array.isArray(item.events)&&item.events.length<=300)
      const events=item.events.map(event=>[clean(event[0]),clean(event[1]),clean(event[2]),clean(event[3])])
      return sql('INSERT OR REPLACE INTO cases VALUES(?,?)',item.reg,JSON.stringify(events))
    })
    await db.batch([...commands,log('Updated discipline summaries for '+commands.length+' students')])
    return json({})
  }
  if(op==='backup'){
    check(admin)
    return json({college:data,periods:(await rows('SELECT * FROM periods')).map(unpack),cases:await rows('SELECT * FROM cases'),history:await rows('SELECT * FROM history'),accounts:await rows('SELECT login,name,role,scope,disabled FROM staff_accounts')})
  }
  if(op==='versions'){
    check(admin)
    return json(await rows('SELECT k,version,at FROM snapshots ORDER BY rowid DESC LIMIT 60'))
  }
  if(op==='snapshot'){
    check(admin)
    return json(await sql('SELECT * FROM snapshots WHERE k=? AND version=?',clean(b.k),b.version).first())
  }
  if(op==='account'){
    check(admin)
    valid(['Faculty','Student','Parent','HOD'].includes(b.role))
    const single=['Student','Parent'].includes(b.role)
    valid(Array.isArray(b.scope)&&b.scope.length&&(!single||b.scope.length===1)&&b.scope.every(i=>Number.isInteger(i)&&(single?people[i]:groups[i])),'Select an assigned section or student')
    await create(b.role,b.scope);await log('Created '+b.role+' '+login()).run()
    return json({})
  }
  if(op==='access'){
    check(admin&&login()!==actor)
    const target=await sql('SELECT * FROM staff_accounts WHERE login=?',login()).first()
    valid(target&&['HOD','Faculty'].includes(target.role)&&Array.isArray(b.scope)&&b.scope.length&&b.scope.every(i=>Number.isInteger(i)&&groups[i]))
    await db.batch([sql('UPDATE staff_accounts SET scope=?,token=NULL WHERE login=?',JSON.stringify(b.scope),login()),log('Updated sections for '+login())])
    return json({})
  }
  if(op==='disable'){
    check(admin&&login()!==actor)
    await db.batch([sql('UPDATE staff_accounts SET disabled=?,token=NULL WHERE login=?',+!!b.disabled,login()),log('Changed access for '+login())])
    return json({})
  }
  if(op==='password'){
    if(login()===actor)check(await digest(b.current,u.salt)===u.hash,'Current password is incorrect')
    else check(admin)
    const salt=uuid(),hash=await digest(b.password,salt)
    await db.batch([sql('UPDATE staff_accounts SET salt=?,hash=?,token=NULL,failed=0,retry=0 WHERE login=?',salt,hash,login()),sql('DELETE FROM recovery WHERE login=?',login()),log('Password reset for '+login())])
    return json({})
  }
  const fresh=n=>check(b.rev===n,'This register changed. Refresh before retrying.',409)
  const changed=result=>check(result.meta.changes,'This record changed. Refresh first.',409)
  if(['rollover','academic','holidays','allocate','correctIds','group','subject','student','import','limit','holiday','promote','policy','year','mentor'].includes(op)){
    check(admin);fresh(meta.rev)
    if(op==='rollover'){
      valid(typeof b.year==='string'&&(!data.year||Number(b.year.slice(0,4))>Number(data.year.slice(0,4))),'Choose a later academic year')
      valid(/^20\d\d-\d\d$/.test(b.year)&&+b.year.slice(-2)===(+b.year.slice(0,4)+1)%100&&b.year!==data.year&&!data.years?.includes(b.year),'Choose a new academic year')
      valid(Array.isArray(b.moves)&&b.moves.length<=groups.length&&new Set(b.moves.map(x=>x.from)).size===b.moves.length)
      const moves=new Map()
      for(const {from,to} of b.moves){
        valid(Number.isInteger(from)&&Number.isInteger(to)&&groups[from]&&groups[to]&&from!==to)
        moves.set(from,to)
      }
      const pending=await rows("SELECT body FROM periods WHERE json_extract(body,'$.done')=0")
      valid(!pending.some(x=>{let r=JSON.parse(x.body);return !r.done&&(moves.has(r.g)||[...moves.values()].includes(r.g))}),'Submit or cancel open periods in affected sections first')
      const roll=new Map()
      for(const a of people)if(!a.off&&!moves.has(a.g))roll.set(a.g,Math.max(roll.get(a.g)||0,a.roll||0))
      for(const a of people.slice().sort((a,b)=>a.g-b.g||a.roll-b.roll))if(!a.off&&moves.has(a.g)){
        a.g=moves.get(a.g);a.roll=(roll.get(a.g)||0)+1;roll.set(a.g,a.roll)
      }
      data.years=[...new Set([...(data.years||[]),data.year,b.year].filter(Boolean))]
      data.year=b.year
    }
    if(op==='academic'){
      valid(/^20\d\d-\d\d$/.test(b.year)&&Number.isInteger(b.sem)&&b.sem>=1&&b.sem<=12)
      const course=clean(b.course,25).toUpperCase()
      const parts=clean(b.sections,100).split(',').map(x=>clean(x,12).toUpperCase())
      const subjectsList=b.subjects?clean(b.subjects,700).split(',').map(x=>clean(x)): []
      for(const suffix of parts){
        const name=['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][b.sem]+' '+course+' '+suffix
        if(!groups.includes(name))groups.push(name)
      }
      for(const sub of subjectsList)if(!subjects.includes(sub))subjects.push(sub)
      data.year=b.year;data.years=[...new Set([...(data.years||[]),b.year])]
    }
    if(op==='allocate'){
      valid(Array.isArray(b.ids)&&b.ids.length&&b.ids.every(i=>Number.isInteger(i)&&people[i]))
      valid(['move','graduate','number'].includes(b.action))
      if(b.action!=='graduate')valid(Number.isInteger(b.g)&&groups[b.g])
      if(b.action==='number')valid(b.ids.every(i=>people[i].g===b.g),'Choose a single section')
      let next=1
      if(b.action==='move')next=1+Math.max(0,...people.filter(a=>a.g===b.g).map(a=>a.roll||0))
      for(const i of b.ids){
        let a=people[i]
        if(b.action==='graduate'){a.off=true;a.graduated=true}
        else{a.g=b.g;a.roll=next++;a.off=false;a.graduated=false}
      }
    }
    if(op==='correctIds'){
      valid(Array.isArray(b.pairs)&&b.pairs.length>0&&b.pairs.length<=1500)
      const seen=new Set()
      for(const pair of b.pairs){
        const i=people.findIndex(a=>a.reg===pair[0])
        const reg=clean(pair[1],40).toUpperCase()
        valid(i>=0&&!seen.has(i)&&/^[A-Z0-9._/-]+$/.test(reg),'Check duplicate or unknown register numbers')
        seen.add(i)
        if(people[i].reg!==reg){
          valid(!people.some(a=>a.reg===reg),'Register number already in use')
          valid(!await sql('SELECT reg FROM cases WHERE reg IN (?,?)',people[i].reg,reg).first(),'Reconcile discipline records before changing this number')
        }
        Object.assign(people[i],{reg,provisional:false,pending:false})
      }
    }
    if(op==='holidays'){
      if(typeof b.fixed==='boolean')data.fixed=b.fixed
      valid(Array.isArray(b.days)&&(b.days.length||typeof b.fixed==='boolean')&&b.days.length<=366)
      const days=b.days.map(date)
      valid(!await sql('SELECT 1 FROM periods WHERE d IN (SELECT value FROM json_each(?)) LIMIT 1',JSON.stringify(days)).first(),'A selected holiday already has a scheduled period. Review it first.')
      data.holidays=[...new Set([...holidays,...days])].sort()
    }
    if(op==='policy'){valid(Number.isInteger(b.hours)&&b.hours>=0&&b.hours<=720);data.lockHours=b.hours}
    if(op==='year'){
      valid(/^20[0-9]{2}-[0-9]{2}$/.test(b.year),'Use YYYY-YY')
      data.year=b.year
      data.years=[...new Set([...(data.years||[]),b.year])]
    }
    if(op==='mentor'){
      valid(Number.isInteger(b.g)&&groups[b.g]&&(await faculty()).some(x=>x.login===b.teacher&&JSON.parse(x.scope).includes(b.g)))
      data.mentors={...data.mentors,[b.g]:b.teacher}
    }
    if(op==='group'||op==='subject'){
      let list=op==='group'?groups:subjects,name=clean(b.name)
      valid(!list.includes(name),'Name already exists');list.push(name)
    }
    if(op==='limit'){valid(Number.isInteger(b.limit)&&b.limit>0&&b.limit<100);data.limit=b.limit}
    if(op==='holiday'){
      date(b.d)
      if(holidays.includes(b.d))data.holidays=holidays.filter(d=>d!==b.d)
      else {valid(!await sql('SELECT id FROM periods WHERE d=? LIMIT 1',b.d).first(),'A class exists on that date');holidays.push(b.d)}
    }
    if(op==='promote'){
      valid(Number.isInteger(b.from)&&Number.isInteger(b.to)&&groups[b.from]&&groups[b.to]&&b.from!==b.to)
      let max=Math.max(0,...people.filter(p=>p.g===b.to).map(p=>p.roll||0))
      people.filter(a=>a.g===b.from&&!a.off).sort((a,b)=>(a.roll||0)-(b.roll||0)).forEach(a=>{a.g=b.to;a.roll=++max})
    }
    if(op==='import'||op==='student'){
      let items=op==='student'?[b]:b.items
      valid(Array.isArray(items)&&items.length&&items.length<=1500)
      for(const a of items){
        let id=op==='student'?b.i:-1,reg=clean(a.reg,40).toUpperCase()
        valid(Number.isInteger(a.g)&&groups[a.g]&&(id===-1||Number.isInteger(id)&&people[id]),'Choose a valid section')
        valid(!people.some((p,j)=>p.reg===reg&&id!==j),'Duplicate register number '+reg)
        const prior=id===-1?{}:people[id]
        if(prior.g!==a.g)prior.roll=1+Math.max(0,...people.filter(p=>p.g===a.g).map(p=>p.roll||0))
        if(!a.off)prior.graduated=false
        people[id===-1?people.length:id]={...prior,reg,name:clean(a.name),g:a.g,off:!!a.off,provisional:!!prior.provisional&&a.verified!==true}
      }
    }
    changed(await sql('UPDATE college SET rev=rev+1,body=? WHERE rev=?',JSON.stringify(data),meta.rev).run())
    await log('Updated '+op+' '+(b.reg||b.name||b.d||b.limit||'')).run()
    return json({})
  }
  const checkTeacher=async(g,t)=>valid((await faculty()).some(f=>f.login===t&&JSON.parse(f.scope).includes(g)),'Choose a faculty member assigned to this section')
  if(op==='schedule'){
    check(manager&&allowed(b.g))
    valid(Number.isInteger(b.g)&&groups[b.g]&&Number.isInteger(b.s)&&subjects[b.s]&&Number.isInteger(b.p)&&b.p>=1&&b.p<=16)
    await checkTeacher(b.g,b.teacher)
    let start=Date.parse(date(b.d)),end=Date.parse(date(b.end))
    valid(end>=start&&end-start<=180*86400000,'Choose up to 180 days')
    let queries=[]
    const weekdays=b.weekdays||[new Date(start).getUTCDay()]
    valid(Array.isArray(weekdays)&&weekdays.length&&weekdays.every(i=>Number.isInteger(i)&&i>=0&&i<=6))
    const targets=[b.g,...(b.extra||[])]
    valid(targets.length<=3&&(!b.batch||targets.length===1),'Use either combined classes or a lab batch')
    for(const section of targets){
    check(Number.isInteger(section)&&groups[section]&&allowed(section))
    if(section!==b.g)await checkTeacher(section,b.teacher)
    let m={}
    people.forEach((a,i)=>{if(!a.off&&a.g===section&&(!b.language||a.language===b.language)&&(!b.batch||b.batch.includes(i)))m[i]=0})
    valid(Object.keys(m).length,'Add active students first')
    valid(/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time))
    for(let x=start;x<=end;x+=86400000){
      if(!weekdays.includes(new Date(x).getUTCDay()))continue
      const d=iso(x)
      if(holidays.includes(d)||data.fixed&&['01-26','08-15','10-02'].includes(d.slice(5)))continue
      let r={id:uuid(),year:data.year||"Earlier",g:section,language:b.language?clean(b.language,25):'',combined:targets.length>1,s:b.s,p:b.p,teacher:b.teacher,d,m,done:false,requests:[],time:clean(b.time,10),batch:!!b.batch}
      queries.push(sql('INSERT INTO periods VALUES(?,?,?,?,?,0,?)',r.id,r.g,d,r.p,r.teacher,JSON.stringify(r)))
    }
    }
    valid(queries.length&&queries.length<=90,'Select between 1 and 90 periods per series, excluding holidays')
    try{await db.batch([...queries,log('Scheduled '+queries.length+' classes for '+groups[b.g]+' on '+b.d)])}
    catch{check(false,'Period already scheduled or unable to save the series',409)}
    return json({count:queries.length})
  }
  if(op==='scan'){
    check(u.role==='Student')
    const match=await sql('SELECT id FROM codes WHERE code=? AND expires>?',clean(b.code),now).first()
    valid(match,'Expired or invalid code')
    b.id=match.id
  }
  const row=await sql('SELECT * FROM periods WHERE id=?',clean(b.id)).first()
  check(row)
  const r=unpack(row)
  check(canRead(r))
  if(op==='proof'){
    const x=r.requests.find(x=>x.key===b.key)
    check(x&&(manager||actor===x.by))
    return json(await sql('SELECT body FROM media WHERE key=?','proof:'+x.key).first())
  }
  if(['scan','code','scans'].includes(op)){
    check(!r.done&&r.d===iso(now)&&!late(r),'QR check-in is closed')
    if(op==='scan'){
      await sql('INSERT OR IGNORE INTO scans VALUES(?,?)',r.id,scope[0]).run()
      return json({})
    }
    check(!student)
    if(op==='scans')return json((await rows('SELECT student FROM scans WHERE id=?',r.id)).map(x=>x.student))
    const code=uuid()
    await sql('INSERT OR REPLACE INTO codes VALUES(?,?,?)',r.id,code,now+45000).run()
    return json({code})
  }
  fresh(r.rev)
  let detail=groups[r.g]+' '+r.d+' P'+r.p+' '+op
  const before={...r.m},submitted=r.done
  if(op==='cover'){
    check(u.role==='Faculty'&&!r.done&&!r.cover)
    r.cover={by:actor,reason:clean(b.reason,200)}
  }else if(op==='decline'){
    check(manager&&r.cover&&!r.done);delete r.cover
  }else if(op==='substitute'){
    delete r.cover
    check(manager&&!r.done);await checkTeacher(r.g,b.teacher);r.teacher=b.teacher;detail+=' '+r.teacher
  }else if(op==='cancel'){
    check(manager&&!r.done)
    changed(await sql('DELETE FROM periods WHERE id=? AND rev=?',r.id,r.rev).run())
    await log(detail).run();return json({})
  }else if(op==='mark'){
    if(b.expectedLogin)check(b.expectedLogin===actor,'Sign in with the original account to sync')
    valid(b.m&&typeof b.m==='object'&&!Array.isArray(b.m))
    check(!student&&(manager||!late(r))&&(!r.done||manager)&&r.d<=iso(now),'Locked or future register')
    if(r.done){valid(b.done);detail+=' '+clean(b.reason,250)}
    valid(b.m&&Object.keys(b.m).length===Object.keys(r.m).length)
    for(const i in r.m){
      valid(Number.isInteger(b.m[i])&&b.m[i]>=0&&b.m[i]<=5)
      if(r.done&&b.m[i]!==r.m[i])detail+=' '+people[i].reg+' '+r.m[i]+'→'+b.m[i]
    }
    r.m=b.m;r.done=!!b.done;r.draft=!r.done;detail+=r.done?' submitted':' draft'
  }else if(op==='request'){
    check(u.role!=='Parent'&&(!student||scope[0]===b.i))
    valid(Number.isInteger(b.i)&&Object.hasOwn(r.m,b.i)&&Number.isInteger(b.v)&&b.v>=0&&b.v<=5&&r.done&&r.m[b.i]!==b.v)
    valid(!r.requests.some(x=>x.i===b.i&&x.state==='Pending'),'A request is already pending')
    const key=uuid()
    if(b.proof){
      valid(typeof b.proof==='string'&&b.proof.length<600000&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(b.proof))
      await sql('INSERT INTO media VALUES(?,?)','proof:'+key,b.proof).run()
    }
    r.requests.push({key,proof:!!b.proof,i:b.i,by:actor,old:r.m[b.i],v:b.v,reason:clean(b.reason,250),state:'Pending'})
  }else if(op==='decide'){
    check(manager)
    const x=r.requests.find(a=>a.key===b.key&&a.state==='Pending')
    valid(x&&(!b.yes||r.m[x.i]===x.old),'Stale request. Reject it and request again.')
    if(b.yes)r.m[x.i]=x.v
    x.state=b.yes?'Approved':'Rejected';detail+=' '+people[x.i].reg+' '+x.state+' '+x.old+'→'+x.v
  }else check(false)
  if(submitted&&['mark','decide'].includes(op)){
    r.edits=r.edits||[]
    for(const i in before)if(before[i]!==r.m[i])r.edits.push({i:+i,from:before[i],to:r.m[i],by:actor,at:new Date().toISOString(),reason:op==='decide'?'Approved request':b.reason})
  }
  changed(await sql('UPDATE periods SET rev=rev+1,teacher=?,body=? WHERE id=? AND rev=?',r.teacher,JSON.stringify(r),r.id,r.rev).run())
  await log(detail).run()
  return json({})
}
async function archive(env,manual=false){
  if(!env.BUCKET)return
  const db=env.DB,stamp=new Date().toISOString()
  const key='attendance/'+iso(Date.now())+(manual?'-'+stamp.replace(/[:.]/g,'-'):'-daily')+'.json'
  const query=async s=>(await db.prepare(s).all()).results
  const meta=await db.prepare('SELECT * FROM college WHERE id=1').first()
  const payload={created:stamp,rev:meta.rev,college:JSON.parse(meta.body),
    periods:await query('SELECT * FROM periods'),cases:await query('SELECT * FROM cases'),
    accounts:await query('SELECT login,name,role,scope,disabled FROM staff_accounts'),
    history:await query('SELECT * FROM history')}
  await env.BUCKET.put(key,JSON.stringify(payload),{httpMetadata:{contentType:'application/json'}})
  return key
}
export default {async fetch(req,env,ctx){
  const path=new URL(req.url).pathname
  try{
    if(path==='/crest.webp')return new Response(Uint8Array.from(atob(crest),c=>c.charCodeAt(0)),{headers:{'content-type':'image/webp'}})
    if(path==='/api'){check(!req.headers.get('sec-fetch-site')||['same-origin','none'].includes(req.headers.get('sec-fetch-site')));const result=await api(req,env)
      if(result.ok&&env.BUCKET&&ctx&&req.headers.get('cookie')?.includes('__Host-rns=')&&req.headers.get('x-rns-action')==='load'){
        const user=await env.DB.prepare('SELECT 1 FROM staff_accounts WHERE token=? AND disabled=0 AND expires>?').bind(req.headers.get('cookie').match(/__Host-rns=([^;]+)/)?.[1]||'',Date.now()).first()
        if(user)ctx.waitUntil((async()=>{if(!await env.BUCKET.head('attendance/'+iso(Date.now())+'-daily.json'))await archive(env)})())
      }
      return result}
    if(path==='/sw.js')return new Response(sw,{headers:{'Content-Type':'text/javascript'}})
    if(path==='/manifest.webmanifest')return Response.json({name:'RNS Attend',short_name:'Attend',start_url:'/',display:'standalone',theme_color:'#007e71',background_color:'#f5f8fa',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml'}]})
    if(path==='/icon.svg')return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="#007e71"/><path d="M20 50l20 20 40-40" fill="none" stroke="white" stroke-width="10"/></svg>',{headers:{'content-type':'image/svg+xml'}})
    return new Response(env.RESEND_API_KEY&&env.RECOVERY_FROM?html.replace('/*MAIL_READY*/false','true'):html,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-cache','X-Content-Type-Options':'nosniff','referrer-policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'" }})
  }catch(e){return e instanceof Response?e:new Response('Unable to complete request. Check the database and try again.',{status:500})}
}}
