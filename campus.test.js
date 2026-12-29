import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn,execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

test('accounts, private reports, feedback, restart, moderation and logout',async t=>{
  const env = {...process.env,BIND_HOST:'127.0.0.1',PORT:'0',DATA_DIR:mkdtempSync(tmpdir()+'/campus-')}
  let server,url
  async function start(){
    server = spawn(process.execPath,['server.js'],{env,stdio:['ignore','pipe','inherit']})
    url = String((await once(server.stdout,'data'))[0]).trim()
  }
  async function stop(){
    server.kill()
    await once(server,'exit')
  }
  t.after(async()=>{
    if (server.exitCode===null && !server.signalCode) await stop()
    rmSync(env.DATA_DIR,{recursive:true})
  })
  await start()
  async function post(path,fields,cookie='',expected=204){
    const body = new FormData()
    for(const [key,value] of Object.entries(fields)) body.append(key,value)
    const res = await fetch(url+'/api/'+path,{method:'POST',headers:{cookie,'X-Campus':'1'},body})
    assert.equal(res.status,expected,await res.text())
    return res.headers.get('set-cookie')?.split(';')[0]
  }
  const get = (cookie,path='/api/dashboard')=>fetch(url+path,{headers:{cookie}})
  const dashboard = async cookie=>(await get(cookie)).json()
  const health = await fetch(url+'/api/health')
  assert.equal(health.headers.get('access-control-allow-origin'),'https://sankarjuturi.github.io')
  assert.deepEqual(await health.json(),{service:'CleanCampus',online:true})
  const credentials = {username:'alex',password:'test-password'}
  const member = await post('signup',credentials)
  await post('signup',credentials,'',409)
  await post('login',{...credentials,password:'wrong-password'},'',401)
  const staff = await post('signup',{...credentials,username:'staff'})
  const fields = {location:'Library',description:'Full bin'}
  await post('reports',fields,member,400)
  const photo = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')])
  await post('reports',{...fields,photo},member)
  await post('feedback',{name:'Alex',email:'a@example.org',message:'More bins'},member)
  assert.equal((await dashboard(staff)).reports.length,0)
  assert.equal((await dashboard(staff)).feedback.length,0)
  assert.equal((await get(staff,'/photos/1')).status,404)
  const update = {id:'1',status:'Resolved'}
  await post('status',update,member,403)
  await stop()
  execFileSync(process.execPath,['server.js','promote','staff'],{env})
  await start()
  assert.equal((await dashboard(staff)).feedback[0].message,'More bins')
  assert.equal((await get(staff,'/photos/1')).headers.get('content-type'),'image/png')
  assert.deepEqual((await dashboard(member)).accounts,[])
  const accounts = (await dashboard(staff)).accounts
  assert.equal(accounts.length,2)
  assert.equal(accounts.find(a=>a.username==='alex').reports,1)
  assert.equal(accounts.find(a=>a.username==='staff').admin,1)
  const reply = {id:'1',message:'New bins arriving Monday'}
  await post('reply',reply,member,403)
  await post('reply',{...reply,message:' '},staff,400)
  await post('reply',{...reply,id:'99'},staff,404)
  await post('reply',reply,staff)
  const other = await post('signup',{...credentials,username:'other'})
  assert.deepEqual((await dashboard(other)).feedback,[])
  await stop()
  await start()
  const [saved] = (await dashboard(member)).feedback[0].replies
  assert.equal(saved.username,'staff')
  assert.equal(saved.message,reply.message)
  await post('delete-report',{id:'1'},other,404)
  await post('reports',{...fields,photo},member)
  await post('delete-report',{id:'2'},member)
  assert.equal((await get(staff,'/photos/2')).status,404)
  await post('reports',{...fields,photo},member)
  await post('delete-report',{id:'2'},staff,404)
  await post('status',{id:'3',status:'In progress'},staff)
  await post('delete-report',{id:'3'},staff)
  await post('status',update,staff)
  await post('status',{id:'1',status:'Submitted'},staff,409)
  await post('delete-report',{id:'1'},member,409)
  assert.equal((await dashboard(member)).reports[0].status,'Resolved')
  assert.deepEqual((await dashboard(member)).leaders,[{username:'alex',total:1}])
  await post('delete-feedback',{id:'1'},other,404)
  assert.equal((await dashboard(member)).feedback[0].replies.length,1)
  await post('delete-feedback',{id:'1'},staff)
  assert.deepEqual((await dashboard(member)).feedback,[])
  await post('feedback',{name:'Alex',email:'a@example.org',message:'Another suggestion'},member)
  await post('delete-feedback',{id:'1'},staff,404)
  await post('reply',reply,staff,404)
  await post('delete-feedback',{id:'2'},member)
  assert.deepEqual((await dashboard(staff)).feedback,[])
  assert.equal((await get(member,'/api/activity?username=staff')).status,403)
  await post('logout',{},member)
  const history = await (await get(staff,'/api/activity?username=alex')).json()
  assert.ok(history.events.every(e=>e.username==='alex'))
  assert.equal(history.events[0].action,'Signed out')
  const all = await (await get(staff,'/api/activity?')).json()
  assert.ok(all.events.some(e=>e.username==='staff' && e.action.includes('Deleted feedback #1')))
  assert.ok(all.events.some(e=>e.action.includes('Resolved')))
  assert.ok(!JSON.stringify(all).includes('More bins'))
  assert.equal(await dashboard(member),null)
  const returning = await post('login',credentials)
  assert.equal((await dashboard(returning)).reports.length,1)
  await post('delete-report',{id:'1'},staff)
  const after = await dashboard(returning)
  assert.deepEqual(after.reports,[])
  assert.deepEqual(after.leaders,[])
  assert.equal((await get(staff,'/photos/1')).status,404)
})
