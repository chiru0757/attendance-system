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
'CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, detail TEXT)'
]
const triggers=['college','periods'].flatMap(table=>['UPDATE','DELETE'].map(action=>
  `CREATE TRIGGER IF NOT EXISTS snapshot_${table}_${action} BEFORE ${action} ON ${table}
   BEGIN INSERT OR IGNORE INTO snapshots VALUES('${table}:'||OLD.id,OLD.rev,datetime('now'),OLD.body); END`))
const empty={groups:[],subjects:[],people:[],holidays:[],limit:75}
async function api(req,env){
  check(req.method==='POST'&&req.headers.get('content-type')==='application/json')
  valid(Number(req.headers.get('content-length')||0)<1000000,'Request too large')
  const b=await req.json(), op=b.op, now=Date.now(),db=env.DB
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
    const token=uuid()
    await db.batch([sql('UPDATE staff_accounts SET token=?, expires=?, failed=0,retry=0 WHERE login=? AND hash=?',token,now+28800000,u.login,h),audit(u.login,'Signed in')])
    return json({ok:true},cookie(token))
  }
  const token=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-rns=([^;]+)/)?.[1]
  const u=token&&await sql('SELECT * FROM staff_accounts WHERE token=? AND expires>? AND disabled=0',token,now).first()
  if(!u&&op==='load')return json({setup:!(await sql('SELECT 1 FROM staff_accounts LIMIT 1').first()),key:true})
  check(u,'Please sign in again',401)
  const actor=u.login,admin=u.role==='Super Admin',manager=admin||u.role==='HOD',student=u.role==='Student'||u.role==='Parent',scope=JSON.parse(u.scope)
  const log=detail=>audit(actor,detail)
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
  if(op==='bulk'){
    check(admin)
    valid(Array.isArray(b.items)&&b.items.length>0&&b.items.length<=35)
    const entries=[]
    for(const i of b.items){
      valid(Number.isInteger(i)&&people[i]&&!people[i].off)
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
  if(['group','subject','student','import','limit','holiday','promote','policy','year','mentor'].includes(op)){
    check(admin);fresh(meta.rev)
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
    if(op==='promote'){valid(groups[b.from]&&groups[b.to]&&b.from!==b.to);people.forEach(a=>{if(a.g===b.from&&!a.off)a.g=b.to})}
    if(op==='import'||op==='student'){
      let items=op==='student'?[b]:b.items
      valid(Array.isArray(items)&&items.length&&items.length<=1500)
      for(const a of items){
        let id=op==='student'?b.i:-1,reg=clean(a.reg,40).toUpperCase()
        valid(Number.isInteger(a.g)&&groups[a.g]&&(id===-1||Number.isInteger(id)&&people[id]),'Choose a valid section')
        valid(!people.some((p,j)=>p.reg===reg&&id!==j),'Duplicate register number '+reg)
        people[id===-1?people.length:id]={reg,name:clean(a.name),g:a.g,off:!!a.off}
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
    const targets=[b.g,...(b.extra||[])]
    valid(targets.length<=3&&(!b.batch||targets.length===1),'Use either combined classes or a lab batch')
    for(const section of targets){
    check(Number.isInteger(section)&&groups[section]&&allowed(section))
    if(section!==b.g)await checkTeacher(section,b.teacher)
    let m={}
    people.forEach((a,i)=>{if(!a.off&&a.g===section&&(!b.batch||b.batch.includes(i)))m[i]=0})
    valid(Object.keys(m).length,'Add active students first')
    valid(/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time))
    for(let x=start;x<=end;x+=604800000){
      const d=iso(x)
      if(holidays.includes(d))continue
      let r={id:uuid(),year:data.year||"Earlier",g:section,combined:targets.length>1,s:b.s,p:b.p,teacher:b.teacher,d,m,done:false,requests:[],time:clean(b.time,10),batch:!!b.batch}
      queries.push(sql('INSERT INTO periods VALUES(?,?,?,?,?,0,?)',r.id,r.g,d,r.p,r.teacher,JSON.stringify(r)))
    }
    }
    valid(queries.length,'Selected dates are holidays')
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
  if(op==='substitute'){
    check(manager&&!r.done);await checkTeacher(r.g,b.teacher);r.teacher=b.teacher;detail+=' '+r.teacher
  }else if(op==='cancel'){
    check(manager&&!r.done)
    changed(await sql('DELETE FROM periods WHERE id=? AND rev=?',r.id,r.rev).run())
    await log(detail).run();return json({})
  }else if(op==='mark'){
    valid(b.m&&typeof b.m==='object'&&!Array.isArray(b.m))
    check(!student&&(manager||!late(r))&&(!r.done||manager)&&r.d<=iso(now),'Locked or future register')
    if(r.done){valid(b.done);detail+=' '+clean(b.reason,250)}
    valid(b.m&&Object.keys(b.m).length===Object.keys(r.m).length)
    for(const i in r.m){
      valid(Number.isInteger(b.m[i])&&b.m[i]>=0&&b.m[i]<=4)
      if(r.done&&b.m[i]!==r.m[i])detail+=' '+people[i].reg+' '+r.m[i]+'→'+b.m[i]
    }
    r.m=b.m;r.done=!!b.done;r.draft=!r.done;detail+=r.done?' submitted':' draft'
  }else if(op==='request'){
    check(u.role!=='Parent'&&(!student||scope[0]===b.i))
    valid(Number.isInteger(b.i)&&Object.hasOwn(r.m,b.i)&&Number.isInteger(b.v)&&b.v>=0&&b.v<=4&&r.done&&r.m[b.i]!==b.v)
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
  changed(await sql('UPDATE periods SET rev=rev+1,teacher=?,body=? WHERE id=? AND rev=?',r.teacher,JSON.stringify(r),r.id,r.rev).run())
  await log(detail).run()
  return json({})
}
export default {async fetch(req,env){
  const path=new URL(req.url).pathname
  try{
    if(path==='/crest.webp')return new Response(Uint8Array.from(atob(crest),c=>c.charCodeAt(0)),{headers:{'content-type':'image/webp'}})
    if(path==='/api'){check(!req.headers.get('sec-fetch-site')||['same-origin','none'].includes(req.headers.get('sec-fetch-site')));return await api(req,env)}
    if(path==='/sw.js')return new Response(sw,{headers:{'Content-Type':'text/javascript'}})
    if(path==='/manifest.webmanifest')return Response.json({name:'RNS Attend',short_name:'Attend',start_url:'/',display:'standalone',theme_color:'#007e71',background_color:'#f5f8fa',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml'}]})
    if(path==='/icon.svg')return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="#007e71"/><path d="M20 50l20 20 40-40" fill="none" stroke="white" stroke-width="10"/></svg>',{headers:{'content-type':'image/svg+xml'}})
    return new Response(html,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-cache','X-Content-Type-Options':'nosniff','referrer-policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'" }})
  }catch(e){return e instanceof Response?e:new Response('Unable to complete request. Check the database and try again.',{status:500})}
}}
