const retry = document.querySelector('#retry')
const launch = document.querySelector('#launch')
const state = document.querySelector('#state')
const detail = document.querySelector('#detail')
let timer

async function checkAvailability() {
  if (retry.disabled) return
  clearTimeout(timer)
  retry.disabled = true
  retry.textContent = 'Checking…'
  const controller = new AbortController()
  const timeout = setTimeout(()=>controller.abort(),6000)
  const options = {cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal}
  try {
    const config = await fetch('backend.json',options)
    if (!config.ok) throw Error()
    const {origin} = await config.json()
    const url = new URL(origin)
    if (url.protocol!=='https:' || url.origin!==origin) throw Error()
    const response = await fetch(origin+'/api/health',options)
    if (!response.ok) throw Error()
    const health = await response.json()
    if (health.service!=='CleanCampus' || health.online!==true) throw Error()
    launch.href = origin
    launch.hidden = false
    state.textContent = 'Server online'
    detail.textContent = 'Sign in to submit reports and follow cleanup progress.'
  } catch {
    launch.hidden = true
    launch.removeAttribute('href')
    state.textContent = 'Server down'
    detail.textContent = 'CleanCampus is unavailable. We’ll check again in 30 seconds. You can still prepare a report below.'
  } finally {
    clearTimeout(timeout)
    retry.disabled = false
    retry.hidden = !launch.hidden
    retry.textContent = 'Try again'
    timer = setTimeout(checkAvailability,30000)
  }
}
retry.onclick = checkAvailability
window.addEventListener('online',checkAvailability)
window.addEventListener('offline',checkAvailability)
checkAvailability()
