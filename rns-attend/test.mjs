import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import app from './dist/server/index.js'
const connection=new DatabaseSync(':memory:')
const DB={
  prepare(text){
    let statement=connection.prepare(text),args=[]
    return {bind(...a){args=a;return this},first(){return statement.get(...args)},all(){return {results:statement.all(...args)}},run(){return {meta:statement.run(...args)}}}
  },
  batch(commands){
    connection.exec('BEGIN')
    try{const result=commands.map(c=>c.run());connection.exec('COMMIT');return result}
    catch(e){connection.exec('ROLLBACK');throw e}
  }
}
const key=crypto.randomUUID(),password=crypto.randomUUID()
const cookies={}
async function call(user,op,data={},expected=200){
  const r=await app.fetch(new Request('https://local/api',{method:'POST',headers:{'content-type':'application/json',cookie:cookies[user]||''},body:JSON.stringify({op,...data})}),{DB,SETUP_KEY:key})
  const body=await r.text()
  assert.equal(r.status,expected,op+' '+user+' '+body.slice(0,100))
  if(r.headers.has('set-cookie'))cookies[user]=r.headers.get('set-cookie').split(';')[0]
  if(r.ok)return JSON.parse(body)
}
const load=u=>call(u,'load')
assert.equal((await load('admin')).setup,true)
const admin={login:'admin',name:'Administrator',password,key}
await call('admin','setup',admin)
await call('admin','setup',{...admin,login:'other'},400)
await call('admin','login',admin)
await call('anonymous','group',{name:'A'},401)
await call('admin','group',{name:'VI BCA A',rev:0})
await call('admin','group',{name:'VI BCA B',rev:1})
await call('admin','subject',{name:'Python',rev:2})
await call('admin','import',{items:Array.from({length:160},(_,i)=>({reg:'R'+i,name:'Student '+i,g:Math.floor(i/80)})),rev:3})
for(const [login,role,scope] of [['teacher','Faculty',[0]],['head','HOD',[0]],['other','Faculty',[1]],['student','Student',[1]],['parent','Parent',[1]]]){
  await call('admin','account',{login,role,scope,password,name:login})
  await call(login,'login',{login,password})
}
const d='2026-01-01',schedule={g:0,p:2,s:0,d,end:'2026-01-08',teacher:'teacher',time:'10:00'}
await call('head','schedule',schedule)
await call('head','schedule',schedule,409)
assert.equal((await load('other')).sessions.length,0)
let r=(await load('teacher')).sessions[0]
assert.equal(Object.keys(r.m).length,80)
const mark={id:r.id,m:{...r.m,1:1},rev:0,done:true}
await call('other','mark',mark,403)
await call('student','mark',mark,403)
await call('teacher','mark',{...mark,done:false})
await call('teacher','mark',mark,409)
await call('teacher','mark',{...mark,rev:1})
await call('teacher','mark',{...mark,rev:2},403)
let student=await load('student')
assert.deepEqual(student.sessions[0].m,{'1':1})
assert.equal(student.people.filter(Boolean).length,1)
let change={id:r.id,i:1,rev:2,v:3,reason:'College event'}
await call('parent','request',change,403)
await call('student','request',change)
let pending=(await load('head')).sessions[0].requests[0]
await call('head','decide',{id:r.id,rev:3,key:pending.key,yes:true})
assert.equal((await load('parent')).sessions[0].m[1],3)
const html=await (await app.fetch(new Request('https://local/'),{})).text()
const script=html.split('<script>')[1].split('</script>')[0].split("window.addEventListener('online'")[0]
const renderTest=new Function('document','state','assert',script+`
db=state;student=db.me.scope[0]??0;db.requests=db.sessions.flatMap((r,i)=>r.requests.map(x=>({...x,r:i})))
for(const tab of ['Overview','Calendar','Reports','Requests',...isStu()?[]:['Students','Attendance','Timetable','Records'],'Notifications',...manager()?['Discipline']:[],...admin()?['Settings','Faculty','Academics','Backup']:[]]){
  page=tab;render()
  assert.ok($('app').innerHTML.includes('<section'))
  for(const h of $('app').innerHTML.matchAll(/onclick="([^"]+)"/g))new Function(h[1])
}
assert.ok(eligibility([...Array(28).fill(0),...Array(12).fill(1)]).includes('next 8'))
`)
for(const user of ['teacher','other','head','student','admin','parent']){
  let elements={}
  renderTest({getElementById:id=>elements[id]??={}},await load(user),assert)
}
await call('admin','disable',{login:'teacher',disabled:true})
assert.equal((await load('teacher')).me,undefined)
console.log('Passed account, scope, duplicate, draft, conflict, correction, report and rendering tests')
await call('admin','policy',{rev:4,hours:48})
await call('admin','year',{rev:5,year:'2026-27'})
await call('admin','mentor',{rev:6,g:0,teacher:'other'},400)
const issued=await call('admin','bulk',{items:[2,3]})
const [login,,code]=issued.accounts[0]
await call('new','recover',{login,code,password})
await call('new','recover',{login,code,password},403)
await call('new','login',{login,password})
assert.equal((await load('new')).people.filter(Boolean).length,1)
await call('new','backup',{},403)
assert.ok((await call('admin','versions')).length>0)
await call('admin','disable',{login:'teacher',disabled:false})
await call('teacher','login',{login:'teacher',password})
const today=new Date(Date.now()+19800000).toISOString().slice(0,10)
await call('admin','schedule',{...schedule,p:8,d:today,end:today})
const period=(await load('teacher')).sessions.at(-1)
const ticket=await call('teacher','code',{id:period.id})
await call('student','scan',ticket)
await call('parent','scan',ticket,403)
await call('other','scans',{id:period.id},403)
assert.deepEqual(await call('teacher','scans',{id:period.id}),[1])
await call('admin','discipline',{items:[{reg:'R1',events:[['1','Uniform','2026-12-01','Resolved']]}]})
assert.equal((await load('head')).discipline.R1.length,1)
assert.deepEqual((await load('student')).discipline,{})
console.log('Passed recovery, QR roster, backup history, policy and discipline tests')
await call('teacher','login',{login:'teacher',password,portal:'admin'},403)
await call('admin','academic',{rev:6,year:'2026-27',course:'BCA',sem:6,sections:'A,B,C',subjects:'Hindi,Kannada'})
await call('admin','holidays',{rev:7,days:['2026-02-03']})
await call('admin','allocate',{rev:8,action:'move',ids:[22,23],g:2})
await call('admin','correctIds',{rev:9,pairs:[['R22','REG2026']]})
assert.equal((await load('admin')).people[22].reg,'REG2026')
assert.equal((await load('admin')).people[23].roll,2)
await call('head','allocate',{rev:10,action:'graduate',ids:[22]},403)
await call('admin','allocate',{rev:10,action:'graduate',ids:[22]})
assert.ok((await load('admin')).people[22].off)
await call('teacher','cover',{id:period.id,rev:0,reason:'Substitution test'})
assert.ok((await load('head')).sessions.at(-1).cover)
await call('head','decline',{id:period.id,rev:1})
await call('admin','restorePeriod',{id:r.id,version:3,rev:4,reason:'Check restoration'})
assert.equal((await load('parent')).sessions[0].m[1],1)
assert.equal((await load('parent')).sessions[0].edits,undefined)
await call('admin','schedule',{...schedule,language:'HINDI',p:13,d:'2026-02-02',end:'2026-02-04',weekdays:[1,2,3]},400)
let scheduled=await call('head','schedule',{...schedule,p:13,d:'2026-02-02',end:'2026-02-04',weekdays:[1,2,3]})
assert.equal(scheduled.count,2)
await call('teacher','archive',{key:'attendance/fake.json'},403)
await call('teacher','portrait',{i:120},403)
console.log('Passed portal permissions, assignments, holiday skips, weekly timetable, substitutes and restore tests')
