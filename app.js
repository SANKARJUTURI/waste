const $ = selector => document.querySelector(selector)
const tabs = document.querySelectorAll('[data-tab]')
const statuses = ['Submitted','In progress','Resolved']
let signup = false
let current = 'home'

function element(tag,text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function show(tab) {
  current = tab
  if (tab==='accounts') activity()
  $('#notice').textContent = ''
  for (const button of tabs) {
    const active = button.dataset.tab === tab
    button.setAttribute('aria-pressed',active)
    $('#'+button.dataset.tab).hidden = !active
  }
}
function statusLabel(status) {
  return status==='Resolved' ? 'Cleaned' : status
}
function reportCard(report,admin) {
  const card = element('article','')
  const link = element('a','')
  link.href = '/photos/'+report.id
  link.target = '_blank'
  const img = element('img','')
  img.src = link.href
  img.alt = 'View full photo'
  img.loading = 'lazy'
  link.append(img)
  card.append(link,element('small','#'+report.id+' · '+report.username+' · '+report.created+' UTC'),
    element('h3',report.location),element('p',report.description))
  if (report.status==='Resolved') {
    card.append(element('b','Cleaned · Final'))
    if (!admin) return card
  } else if (admin) {
    const form = element('form','')
    form.dataset.api = 'status'
    const select = element('select','')
    select.name = 'status'
    select.setAttribute('aria-label','Status for report '+report.id)
    for (const status of statuses) select.add(new Option(statusLabel(status),status,false,status===report.status))
    form.dataset.id = report.id
    form.append(select,element('button','Update'))
    card.append(form)
  } else card.append(element('b',report.status))
  const remove = element('form','')
  remove.dataset.api = 'delete-report'
  remove.dataset.id = report.id
  remove.append(element('button','Delete report'))
  card.append(remove)
  return card
}
let selected = ''
let requestId = 0
function localTime(timestamp) {
  return new Date(timestamp.replace(' ','T')+'Z').toLocaleString()
}
async function activity(before='') {
  const request = ++requestId
  const list = $('#timeline div')
  $('#timeline h3').textContent = selected ? 'Activity for @'+selected : 'All account activity'
  $('#everyone').hidden = !selected
  $('#older').hidden = true
  if (!before) list.textContent = 'Loading…'
  try {
    const params = new URLSearchParams({username:selected,before})
    const response = await fetch('/api/activity?'+params)
    if (!response.ok) throw Error(await response.text())
    const {events,more} = await response.json()
    if (request!==requestId) return
    if (!before) list.textContent = events.length ? '' : 'No recorded activity yet.'
    for (const event of events) {
      const row = element('div','')
      row.append(element('small',localTime(event.created)),element('strong','@'+event.username),element('span',event.action))
      list.append(row)
    }
    $('#older').hidden = !more
    $('#older').onclick = ()=>activity(events.at(-1).id)
  } catch(error) {
    if (request===requestId) list.textContent = error.message
  }
}
$('#everyone').onclick = ()=>{
  selected = ''
  activity()
}
function filterAccounts() {
  const term = $('#search').value.trim().toLowerCase()
  for (const row of document.querySelectorAll('#accounts li')) {
    row.hidden = !row.dataset.username.toLowerCase().includes(term)
  }
}
$('#search').oninput = filterAccounts

async function load(tab=current) {
  const response = await fetch('/api/dashboard')
  if (!response.ok) throw Error('Unable to load dashboard')
  const data = await response.json()
  $('#auth').hidden = !!data
  $('#dashboard').hidden = $('#logout').hidden = !data
  $('#account').textContent = data?.user.username || ''
  $('#reports').replaceChildren()
  $('#inbox div').replaceChildren()
  $('#accounts ul').replaceChildren()
  requestId++
  $('#timeline div').replaceChildren()
  if (!data) return
  const {user,reports,leaders,feedback} = data
  $('[data-tab=accounts]').hidden = !user.admin
  $('#accounts h2').textContent = 'Accounts ('+data.accounts.length+')'
  for (const account of data.accounts) {
    const row = element('li','')
    row.dataset.username = account.username
    const button = element('button','View activity')
    button.onclick = ()=>{
      selected = account.username
      activity()
      $('#timeline').scrollIntoView()
    }
    const name = element('strong',account.username+' · '+(account.admin?'Administrator':'Member'))
    const totals = element('span','Reports '+account.reports+' · Feedback '+account.feedback)
    const last = element('small',account.latest?'Last activity '+localTime(account.latest):'No activity recorded')
    row.append(name,totals,last,button)
    $('#accounts ul').append(row)
  }
  filterAccounts()
  $('[data-tab=inbox]').textContent = user.admin ? 'Inbox' : 'My feedback'
  $('#inbox h2').textContent = user.admin ? 'Feedback inbox' : 'My feedback'
  $('#title').textContent = user.admin ? 'Campus reports' : 'My reports'
  $('#counts').textContent = reports.length ? statuses.map(s=>statusLabel(s)+' '+reports.filter(r=>r.status===s).length).join('   ·   ') : 'No reports yet. Choose “Report waste” to add one.'
  for (const report of reports) $('#reports').append(reportCard(report,user.admin))
  $('ol').replaceChildren(...leaders.map(row=>element('li',row.username+' — '+row.total)))
  if (!leaders.length) $('ol').textContent = 'Rankings appear after the first cleanup.'
  if (!feedback.length) $('#inbox div').textContent = 'No feedback yet.'
  for (const item of feedback) {
    const card = element('article','')
    card.append(element('small',item.created+' UTC'),element('h3',item.name+' · '+item.email),element('p',item.message))
    card.prepend(element('b','#'+item.id+' · @'+item.username))
    for (const reply of item.replies) {
      const block = element('blockquote','')
      block.append(element('small','Staff · '+reply.username+' · '+reply.created+' UTC'),element('p',reply.message))
      card.append(block)
    }
    if (user.admin) {
      const form = element('form','')
      form.dataset.api = 'reply'
      form.dataset.id = item.id
      const input = element('textarea','')
      input.name = 'message'
      input.maxLength = 2000
      input.required = true
      input.placeholder = 'Reply to @'+item.username+' in CleanCampus'
      input.setAttribute('aria-label',input.placeholder)
      form.append(input,element('button','Send reply'))
      card.append(form)
    }
    const remove = element('form','')
    remove.dataset.api = 'delete-feedback'
    remove.dataset.id = item.id
    remove.append(element('button','Delete feedback'))
    card.append(remove)
    $('#inbox div').append(card)
  }
  show(tab==='accounts' && !user.admin ? 'home' : tab)
}
function errorMessage(error) {
  $('#notice').textContent = error.message
  window.scrollTo(0,0)
}
async function submit(form,api) {
  if (api==='delete-report' && !confirm('Permanently delete report #'+form.dataset.id+' and its photo? Cleaned reports will also stop counting toward the leaderboard.')) return
  if (api==='status' && form.elements.status.value==='Resolved' &&
      !confirm('Mark report #'+form.dataset.id+' as cleaned? The status will be final. Only administrators can delete the report.')) return
  if (api==='delete-feedback' && !confirm('Permanently delete feedback #'+form.dataset.id+' and all its replies for everyone?')) return
  const button = form ? form.querySelector('button') : $('#logout')
  button.disabled = true
  try {
    const body = new FormData(form || undefined)
    if (form?.dataset.id) body.set('id',form.dataset.id)
    if (body.get('photo')?.size>5242880) throw Error('Choose a photo up to 5 MB')
    const response = await fetch('/api/'+api,{method:'POST',headers:{'X-Campus':'1'},body})
    if (!response.ok) {
      if (response.status===409 && ['status','delete-report'].includes(api)) await load('home')
      if (response.status===401) await load()
      throw Error(await response.text())
    }
    form?.reset()
    if (api==='logout') return location.reload()
    await load(['feedback','reply','delete-feedback'].includes(api)?'inbox':'home')
    $('#notice').textContent = ({'delete-report':'Report deleted','delete-feedback':'Feedback deleted',reply:'Reply sent',feedback:'Feedback sent',reports:'Report submitted',status:'Status updated'})[api] || ''
    window.scrollTo(0,0)
  } catch(error) { errorMessage(error) }
  finally { button.disabled = false }
}
document.addEventListener('submit',event=>{
  event.preventDefault()
  submit(event.target,event.target.dataset.api || (signup?'signup':'login'))
})
$('#toggle').onclick = ()=>{
  signup = !signup
  $('#notice').textContent = ''
  $('#credentials h2').textContent = $('#credentials button').textContent = signup?'Sign up':'Log in'
  $('#toggle').textContent = signup?'Already registered? Log in':'Create an account'
  $('[name=password]').autocomplete = signup?'new-password':'current-password'
}
for (const button of tabs) button.onclick = ()=>show(button.dataset.tab)
for (const button of document.querySelectorAll('#refresh,.reload')) button.onclick = ()=>load().catch(errorMessage)
$('#logout').onclick = ()=>submit(null,'logout')
load().catch(errorMessage)
$('#reportFromTips').onclick = ()=>{
  show('report')
  $('#report input[name=location]').focus()
}
