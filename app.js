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
  $('#notice').textContent = ''
  for (const button of tabs) {
    const active = button.dataset.tab === tab
    button.setAttribute('aria-pressed',active)
    $('#'+button.dataset.tab).hidden = !active
  }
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
  if (admin) {
    const form = element('form','')
    form.dataset.api = 'status'
    const select = element('select','')
    select.name = 'status'
    select.setAttribute('aria-label','Status for report '+report.id)
    for (const status of statuses) select.add(new Option(status,status,false,status===report.status))
    form.dataset.id = report.id
    form.append(select,element('button','Update'))
    card.append(form)
  } else card.append(element('b',report.status))
  return card
}
async function load(tab=current) {
  const response = await fetch('/api/dashboard')
  if (!response.ok) throw Error('Unable to load dashboard')
  const data = await response.json()
  $('#auth').hidden = !!data
  $('#dashboard').hidden = $('#logout').hidden = !data
  $('#account').textContent = data?.user.username || ''
  $('#reports').replaceChildren()
  $('#inbox div').replaceChildren()
  if (!data) return
  const {user,reports,leaders,feedback} = data
  $('[data-tab=inbox]').hidden = !user.admin
  $('#title').textContent = user.admin ? 'Campus reports' : 'My reports'
  $('#counts').textContent = reports.length ? statuses.map(s=>s+' '+reports.filter(r=>r.status===s).length).join('   ·   ') : 'No reports yet. Choose “Report waste” to add one.'
  for (const report of reports) $('#reports').append(reportCard(report,user.admin))
  $('ol').replaceChildren(...leaders.map(row=>element('li',row.username+' — '+row.total)))
  if (!leaders.length) $('ol').textContent = 'Rankings appear after the first cleanup.'
  if (!feedback.length) $('#inbox div').textContent = 'No feedback yet.'
  for (const item of feedback) {
    const card = element('article','')
    card.append(element('small',item.created+' UTC'),element('h3',item.name+' · '+item.email),element('p',item.message))
    $('#inbox div').append(card)
  }
  show(tab==='inbox' && !user.admin ? 'home' : tab)
}
function errorMessage(error) {
  $('#notice').textContent = error.message
  window.scrollTo(0,0)
}
async function submit(form,api) {
  const button = form ? form.querySelector('button') : $('#logout')
  button.disabled = true
  try {
    const body = new FormData(form || undefined)
    if (form?.dataset.id) body.set('id',form.dataset.id)
    if (body.get('photo')?.size>5242880) throw Error('Choose a photo up to 5 MB')
    const response = await fetch('/api/'+api,{method:'POST',headers:{'X-Campus':'1'},body})
    if (!response.ok) {
      if (response.status===401) await load()
      throw Error(await response.text())
    }
    form?.reset()
    if (api==='logout') return location.reload()
    await load('home')
    $('#notice').textContent = ({feedback:'Feedback sent',reports:'Report submitted',status:'Status updated'})[api] || ''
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
$('#refresh').onclick = ()=>load().catch(errorMessage)
$('#logout').onclick = ()=>submit(null,'logout')
load().catch(errorMessage)
