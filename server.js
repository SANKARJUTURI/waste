import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdirSync, readFileSync } from 'node:fs'

const directory = process.env.DATA_DIR || 'data'
mkdirSync(directory, {recursive:true, mode:0o700})
const db = new DatabaseSync(directory + '/campus.sqlite')
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT,
    admin INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, owner INTEGER REFERENCES users, expires INTEGER
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users, location TEXT, description TEXT,
    mime TEXT, photo BLOB, status TEXT DEFAULT 'Submitted', created TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users, name TEXT, email TEXT,
    message TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP
  );
`)
const sql = query => db.prepare(query)
if (process.argv[2] === 'promote') {
  const result = sql('UPDATE users SET admin=1 WHERE username=?').run(process.argv[3] || '')
  console.log(result.changes ? 'Administrator access granted' : 'Register this username first')
  process.exit(result.changes ? 0 : 1)
}

const random = () => randomBytes(32).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const derive = promisify(scrypt)
const statuses = ['Submitted','In progress','Resolved']
const attempts = new Map()
setInterval(() => attempts.clear(), 60000).unref()
function check(condition, message='Invalid submission', status=400) {
  if (!condition) throw Object.assign(new Error(message), {status})
}
async function parse(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= 5*1024*1024+16384, 'Upload too large', 413)
    chunks.push(chunk)
  }
  try {
    return await new Request('http://localhost', {
      method:'POST', headers:req.headers, body:Buffer.concat(chunks)
    }).formData()
  } catch { check(false) }
}
function send(res, body, type='text/html; charset=utf-8') {
  res.setHeader('Content-Type',type)
  res.end(body)
}
async function handle(req,res) {
  const path = req.url
  const token = digest(req.headers.cookie?.match(/(?:^|; *)campus=([a-f0-9]{64})/)?.[1] || '')
  const user = sql('SELECT id,username,admin FROM users JOIN sessions ON owner=id WHERE token=? AND expires>?').get(token,Date.now())
  if (req.method === 'GET') {
    if (path==='/' || path==='/waste.html') return send(res,readFileSync('waste.html'))
    if (path==='/style.css') return send(res,readFileSync('style.css'),'text/css')
    if (path==='/app.js') return send(res,readFileSync('app.js'),'text/javascript')
    if (path==='/api/dashboard') {
      if (!user) return send(res,'null','application/json')
      const reports = sql(`SELECT r.id,username,location,description,status,created FROM reports r
        JOIN users u ON r.owner=u.id WHERE owner=? OR ? ORDER BY r.id DESC`).all(user.id,user.admin)
      const leaders = sql(`SELECT username,count(*) total FROM reports JOIN users ON owner=users.id
        WHERE status='Resolved' GROUP BY owner ORDER BY total DESC,username LIMIT 10`).all()
      const feedback = user.admin ? sql('SELECT name,email,message,created FROM feedback ORDER BY id DESC').all() : []
      return send(res,JSON.stringify({user,reports,leaders,feedback}),'application/json')
    }
    if (user && /^\/photos\/\d+$/.test(path)) {
      const row = sql('SELECT mime,photo FROM reports WHERE id=? AND (owner=? OR ?)').get(path.slice(8),user.id,user.admin)
      if (row) return send(res,row.photo,row.mime)
    }
    check(false,'Not found',404)
  }
  check(req.method==='POST' && req.headers['x-campus']==='1','Request denied',403)
  const auth = ['/api/signup','/api/login'].includes(path)
  check(user || auth,'Please sign in again',401)
  if (auth) {
    const ip = req.socket.remoteAddress
    attempts.set(ip,(attempts.get(ip)||0)+1)
    check(attempts.get(ip)<=20,'Try again in a minute',429)
  }
  const form = await parse(req)
  function field(key,max) {
    const value = form.get(key)
    check(typeof value==='string' && value.trim() && value.length<=max,'Check '+key)
    return key==='password' ? value : value.trim()
  }
  const cookie = (value,seconds) => res.setHeader('Set-Cookie',
    'campus='+value+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+seconds+(process.env.SECURE_COOKIE==='1'?'; Secure':''))
  if (auth) {
    const username = field('username',32)
    const password = field('password',128)
    check(/^[a-zA-Z0-9_-]{3,32}$/.test(username) && password.length>=8,'Check username and password length')
    const existing = sql('SELECT * FROM users WHERE username=?').get(username)
    const salt = existing?.salt || random()
    const hash = await derive(password,salt,64)
    let id
    if (path==='/api/signup') {
      const result = sql('INSERT OR IGNORE INTO users(username,salt,hash) VALUES(?,?,?)').run(username,salt,hash.toString('hex'))
      check(result.changes,'Username already taken',409)
      id = result.lastInsertRowid
    } else {
      check(existing && timingSafeEqual(hash,Buffer.from(existing.hash,'hex')),'Incorrect username or password',401)
      id = existing.id
    }
    const session = random()
    sql('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(),token)
    sql('INSERT INTO sessions VALUES(?,?,?)').run(digest(session),id,Date.now()+86400000)
    cookie(session,86400)
  } else if (path==='/api/logout') {
    sql('DELETE FROM sessions WHERE token=?').run(token)
    cookie('',0)
  } else if (path==='/api/reports') {
    const file = form.get('photo')
    check(file instanceof File && file.size<=5242880,'Choose a JPEG or PNG up to 5 MB')
    const photo = Buffer.from(await file.arrayBuffer())
    const png = photo.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    check(png || photo.subarray(0,3).toString('hex')==='ffd8ff','Choose a JPEG or PNG')
    sql('INSERT INTO reports(owner,location,description,mime,photo) VALUES(?,?,?,?,?)')
      .run(user.id,field('location',120),field('description',1500),png?'image/png':'image/jpeg',photo)
  } else if (path==='/api/feedback') {
    const email = field('email',254)
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Check email address')
    sql('INSERT INTO feedback(owner,name,email,message) VALUES(?,?,?,?)')
      .run(user.id,field('name',100),email,field('message',2000))
  } else if (path==='/api/status') {
    check(user.admin,'Administrator required',403)
    const status = field('status',20)
    check(statuses.includes(status))
    check(sql('UPDATE reports SET status=? WHERE id=?').run(status,field('id',16)).changes,'Report missing',404)
  } else check(false,'Not found',404)
  res.writeHead(204).end()
}
const server = createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
  handle(req,res).catch(error=>{
    if (!error.status) console.error(error)
    res.statusCode = error.status || 500
    send(res,error.status ? error.message : 'Server error','text/plain')
  })
})
server.listen(Number(process.env.PORT ?? 3000),'127.0.0.1',()=>{
  console.log('http://127.0.0.1:'+server.address().port)
})
