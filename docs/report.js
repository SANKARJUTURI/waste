const form = document.querySelector('form')
const share = document.querySelector('#share')
const notice = document.querySelector('[role=status]')
share.hidden = !navigator.share
form.onsubmit = async event => {
  event.preventDefault()
  const place = form.querySelector('#place').value.trim()
  const issue = form.querySelector('#issue').value.trim()
  if (!place || !issue) {
    notice.textContent = 'Enter both the location and description.'
    return
  }
  const text = 'CleanCampus waste report\nLocation: '+place+'\n'+issue
  const photo = form.querySelector('#photo').files[0]
  const data = {text}
  if (photo) data.files = [photo]
  try {
    if (event.submitter===share && (!navigator.canShare || navigator.canShare(data))) {
      await navigator.share(data)
      notice.textContent = 'Check your chosen app to confirm delivery.'
    } else {
      await navigator.clipboard.writeText(text)
      notice.textContent = 'Text copied. Paste it into your message to campus staff.'+(photo?' Attach the photo separately.':'')
    }
  } catch (error) {
    notice.textContent = error.name==='AbortError' ? 'Sharing cancelled.' : 'Copy this text and attach any photo separately.\n\n'+text
  }
}
