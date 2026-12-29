import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdirSync, readFileSync } from 'node:fs'

const tunnel = process.env.CAMPUS_TUNNEL==='1'
const directory = process.env.DATA_DIR || 'data'
mkdirSync(directory, {recursive:true, mode:0o700})
const db = new DatabaseSync(directory + '/campus.sqlite')
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT,
    admin INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, owner INTEGER REFERENCES users, expires INTEGER
  );
  CREATE TABLE IF NOT EXISTS deleted_reports (id INTEGER PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users, location TEXT, description TEXT,
    mime TEXT, photo BLOB, status TEXT DEFAULT 'Submitted', created TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users, name TEXT, email TEXT,
    message TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS replies (
    id INTEGER PRIMARY KEY, feedback_id INTEGER NOT NULL REFERENCES feedback,
    author INTEGER NOT NULL REFERENCES users, message TEXT NOT NULL,
    created TEXT DEFAULT CURRENT_TIMESTAMP
  );
`)
const sql = query => db.prepare(query)
db.exec(`
  BEGIN IMMEDIATE;
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, actor INTEGER REFERENCES users, action TEXT,
    thread INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS activity_actor ON activity(actor,id);
  CREATE INDEX IF NOT EXISTS activity_thread ON activity(thread);
`)
if (!sql("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='log_report'").get()) {
  db.exec(`
    INSERT INTO activity(actor,action,thread,created)
      SELECT owner,'Submitted report #'||id,NULL,created FROM reports
      UNION ALL SELECT owner,'Sent feedback #'||id,id,created FROM feedback
      UNION ALL SELECT author,'Replied to feedback #'||feedback_id,feedback_id,created FROM replies
      ORDER BY created;
    CREATE TRIGGER log_report AFTER INSERT ON reports BEGIN
      INSERT INTO activity(actor,action) VALUES(new.owner,'Submitted report #'||new.id);
    END;
    CREATE TRIGGER log_feedback AFTER INSERT ON feedback BEGIN
      INSERT INTO activity(actor,action,thread) VALUES(new.owner,'Sent feedback #'||new.id,new.id);
    END;
    CREATE TRIGGER log_reply AFTER INSERT ON replies BEGIN
      INSERT INTO activity(actor,action,thread) VALUES(new.author,'Replied to feedback #'||new.feedback_id,new.feedback_id);
    END;
    CREATE TRIGGER log_signup AFTER INSERT ON users BEGIN
      INSERT INTO activity(actor,action) VALUES(new.id,'Registered');
    END;
    CREATE TRIGGER log_admin AFTER UPDATE OF admin ON users WHEN new.admin>old.admin BEGIN
      INSERT INTO activity(actor,action) VALUES(new.id,'Granted administrator access via CLI');
    END;
    CREATE TRIGGER log_login AFTER INSERT ON sessions BEGIN
      INSERT INTO activity(actor,action) VALUES(new.owner,'Signed in');
    END;
    CREATE TRIGGER remove_replies BEFORE DELETE ON feedback BEGIN
      DELETE FROM replies WHERE feedback_id=old.id;
    END;
  `)
}
db.exec('COMMIT')
function transaction(work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    work()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
function record(actor,action) {
  sql('INSERT INTO activity(actor,action) VALUES(?,?)').run(actor,action)
}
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
  if (tunnel) {
    check(req.headers['x-forwarded-proto']==='https','Use HTTPS',403)
    check(req.headers['cf-connecting-ip'],'Tunnel required',403)
    if (req.method==='POST') {
      check(req.headers.origin==='https://'+req.headers.host,'Request denied',403)
      const key = 'post:'+req.headers['cf-connecting-ip']
      attempts.set(key,(attempts.get(key)||0)+1)
      check(attempts.get(key)<=40,'Try again in a minute',429)
    }
  }
  const path = req.url
  if (req.method==='GET' && path==='/api/health') {
    res.setHeader('Access-Control-Allow-Origin','https://sankarjuturi.github.io')
    sql('SELECT id FROM users LIMIT 1').get()
    return send(res,JSON.stringify({service:'CleanCampus',online:true}),'application/json')
  }
  const token = digest(req.headers.cookie?.match(/(?:^|; *)campus=([a-f0-9]{64})/)?.[1] || '')
  const user = sql('SELECT id,username,admin FROM users JOIN sessions ON owner=id WHERE token=? AND expires>?').get(token,Date.now())
  if (req.method === 'GET') {
    if (path==='/' || path==='/waste.html') return send(res,readFileSync('waste.html'))
    if (path==='/style.css') return send(res,readFileSync('style.css'),'text/css')
    if (path==='/srkr-emblem.png') return send(res,readFileSync('srkr-emblem.png'),'image/png')
    if (path==='/app.js') return send(res,readFileSync('app.js'),'text/javascript')
    if (path.startsWith('/api/activity?')) {
      check(user?.admin,'Administrator required',403)
      const params = new URLSearchParams(path.split('?')[1])
      const username = params.get('username') || ''
      const before = Number(params.get('before') || Number.MAX_SAFE_INTEGER)
      check(Number.isSafeInteger(before) && before>0)
      const rows = sql(`SELECT a.id,username,action,created FROM activity a JOIN users ON actor=users.id
        WHERE a.id<? AND (?='' OR username=?) ORDER BY a.id DESC LIMIT 26`).all(before,username,username)
      return send(res,JSON.stringify({events:rows.slice(0,25),more:rows.length>25}),'application/json')
    }
    if (path==='/api/dashboard') {
      if (!user) return send(res,'null','application/json')
      const reports = sql(`SELECT r.id,username,location,description,status,created FROM reports r
        JOIN users u ON r.owner=u.id WHERE owner=? OR ? ORDER BY r.id DESC`).all(user.id,user.admin)
      const leaders = sql(`SELECT username,count(*) total FROM reports JOIN users ON owner=users.id
        WHERE status='Resolved' GROUP BY owner ORDER BY total DESC,username LIMIT 10`).all()
      const accounts = user.admin ? sql(`SELECT username,admin,
        (SELECT created FROM activity WHERE actor=u.id ORDER BY id DESC LIMIT 1) latest,
        (SELECT count(*) FROM reports WHERE owner=u.id) reports,
        (SELECT count(*) FROM feedback WHERE owner=u.id) feedback
        FROM users u ORDER BY latest DESC,username`).all() : []
      const feedback = sql(`SELECT f.id,username,name,email,message,created FROM feedback f
        JOIN users ON owner=users.id WHERE owner=? OR ? ORDER BY f.id DESC`).all(user.id,user.admin)
      const threads = new Map(feedback.map(item => [item.id, item.replies = []]))
      const replies = sql(`SELECT r.feedback_id,u.username,r.message,r.created FROM replies r
        JOIN users u ON r.author=u.id JOIN feedback f ON f.id=r.feedback_id
        WHERE f.owner=? OR ? ORDER BY r.id`).all(user.id,user.admin)
      for (const reply of replies) threads.get(reply.feedback_id)?.push(reply)
      return send(res,JSON.stringify({user,reports,leaders,feedback,accounts}),'application/json')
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
    const ip = tunnel ? req.headers['cf-connecting-ip'] : req.socket.remoteAddress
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
    'campus='+value+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+seconds+(tunnel || process.env.SECURE_COOKIE==='1'?'; Secure':''))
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
    transaction(()=>{
      if (sql('DELETE FROM sessions WHERE token=?').run(token).changes) record(user.id,'Signed out')
    })
    cookie('',0)
  } else if (path==='/api/reports') {
    const file = form.get('photo')
    check(file instanceof File && file.size<=5242880,'Choose a JPEG or PNG up to 5 MB')
    const photo = Buffer.from(await file.arrayBuffer())
    const png = photo.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    check(png || photo.subarray(0,3).toString('hex')==='ffd8ff','Choose a JPEG or PNG')
    // Never reuse a number that a stale report form could still reference.
    if (tunnel) {
      const {used} = sql('SELECT sum(length(photo)) used FROM reports').get()
      check(used+photo.length<=1024**3,'Photo storage full. Contact staff.',507)
    }
    sql(`INSERT INTO reports(id,owner,location,description,mime,photo)
      VALUES(max(coalesce((SELECT max(id) FROM reports),0),
                 coalesce((SELECT max(id) FROM deleted_reports),0))+1,?,?,?,?,?)`)
      .run(user.id,field('location',120),field('description',1500),png?'image/png':'image/jpeg',photo)
  } else if (path==='/api/feedback') {
    const email = field('email',254)
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Check email address')
    // Keep deleted IDs retired so stale forms cannot target a different conversation.
    sql(`INSERT INTO feedback(id,owner,name,email,message)
      VALUES((SELECT coalesce(max(thread),0)+1 FROM activity),?,?,?,?)`)
      .run(user.id,field('name',100),email,field('message',2000))
  } else if (path==='/api/delete-feedback') {
    const id = field('id',16)
    transaction(()=>{
      const deleted = sql('DELETE FROM feedback WHERE id=? AND (owner=? OR ?) RETURNING id,owner')
        .get(id,user.id,user.admin)
      check(deleted,'Feedback missing',404)
      const owner = sql('SELECT username FROM users WHERE id=?').get(deleted.owner)
      record(user.id,'Deleted feedback #'+deleted.id+' from @'+owner.username)
    })
  } else if (path==='/api/reply') {
    check(user.admin,'Administrator required',403)
    const result = sql('INSERT INTO replies(feedback_id,author,message) SELECT id,?,? FROM feedback WHERE id=?')
      .run(user.id,field('message',2000),field('id',16))
    check(result.changes,'Feedback missing',404)
  } else if (path==='/api/delete-report') {
    transaction(()=>{
      const report = sql(`SELECT r.id,r.status,u.username FROM reports r JOIN users u ON r.owner=u.id
        WHERE r.id=? AND (r.owner=? OR ?)`).get(field('id',16),user.id,user.admin)
      check(report,'Report missing',404)
      check(user.admin || report.status!=='Resolved','Only administrators can delete cleaned reports',409)
      sql('INSERT INTO deleted_reports(id) VALUES(?)').run(report.id)
      sql('DELETE FROM reports WHERE id=?').run(report.id)
      record(user.id,'Deleted report #'+report.id+' from @'+report.username)
    })
  } else if (path==='/api/status') {
    check(user.admin,'Administrator required',403)
    const status = field('status',20)
    check(statuses.includes(status))
    transaction(()=>{
      const report = sql('SELECT id,status FROM reports WHERE id=?').get(field('id',16))
      check(report,'Report missing',404)
      check(report.status!=='Resolved','Cleaned reports are final',409)
      if (report.status===status) return
      sql('UPDATE reports SET status=? WHERE id=?').run(status,report.id)
      record(user.id,'Report #'+report.id+' · '+report.status+' → '+status)
    })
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
const host = tunnel ? '127.0.0.1' : process.env.BIND_HOST || '127.0.0.1'
server.listen(Number(process.env.PORT ?? 3000),host,()=>{
  console.log('http://'+host+':'+server.address().port)
})
