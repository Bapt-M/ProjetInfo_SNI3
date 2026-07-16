// Mock du serveur CAS Icam (Apereo) pour la démo locale du SSO.
// Aucune dépendance : node scripts/mock-cas.mjs
import http from 'node:http'
import crypto from 'node:crypto'

const PORT = 3005
const tickets = new Map() // ticket -> email (usage unique)

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)

  if (url.pathname === '/cas/login') {
    const service = url.searchParams.get('service') ?? ''
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><html lang="fr"><body style="font-family:sans-serif;max-width:420px;margin:80px auto">
      <h1>Mock CAS Icam</h1>
      <p>Simulateur local de cas.icam.fr — entrez un email pour « vous authentifier ».</p>
      <form action="/cas/submit" method="get">
        <input type="hidden" name="service" value="${esc(service)}">
        <input name="email" type="email" required placeholder="prenom.nom@2028.icam.fr" style="width:100%;padding:8px">
        <button style="margin-top:12px;padding:8px 16px">Se connecter</button>
      </form></body></html>`)
    return
  }

  if (url.pathname === '/cas/submit') {
    const service = url.searchParams.get('service')
    const email = url.searchParams.get('email')
    if (!service || !email) {
      res.writeHead(400)
      res.end('service et email requis')
      return
    }
    const ticket = 'ST-' + crypto.randomBytes(16).toString('hex')
    tickets.set(ticket, email)
    const sep = service.includes('?') ? '&' : '?'
    res.writeHead(302, { Location: `${service}${sep}ticket=${ticket}` })
    res.end()
    return
  }

  if (url.pathname === '/cas/p3/serviceValidate') {
    const ticket = url.searchParams.get('ticket')
    const email = ticket && tickets.get(ticket)
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' })
    if (!email) {
      res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationFailure code="INVALID_TICKET">ticket inconnu ou déjà consommé</cas:authenticationFailure>
</cas:serviceResponse>`)
      return
    }
    tickets.delete(ticket)
    res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationSuccess>
    <cas:user>${esc(email.split('@')[0])}</cas:user>
    <cas:attributes>
      <cas:mail>${esc(email)}</cas:mail>
    </cas:attributes>
  </cas:authenticationSuccess>
</cas:serviceResponse>`)
    return
  }

  res.writeHead(404)
  res.end('not found')
})

server.listen(PORT, () => console.log(`Mock CAS : http://localhost:${PORT}/cas/login`))
