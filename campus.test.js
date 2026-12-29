import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn,execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

test('accounts, private reports, feedback, restart, moderation and logout',async t=>{
  const env = {...process.env,PORT:'0',DATA_DIR:mkdtempSync(tmpdir()+'/campus-')}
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
  await post('status',update,staff)
  assert.equal((await dashboard(member)).reports[0].status,'Resolved')
  assert.deepEqual((await dashboard(member)).leaders,[{username:'alex',total:1}])
  await post('logout',{},member)
  assert.equal(await dashboard(member),null)
  assert.equal((await dashboard(await post('login',credentials))).reports.length,1)
})
