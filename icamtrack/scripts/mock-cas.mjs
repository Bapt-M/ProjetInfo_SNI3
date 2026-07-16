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
    // Disposition inspirée de la vraie page cas.icam.fr : panneau gauche jaune
    // avec photo plein cadre, panneau droit blanc avec logo + formulaire.
    // Les images sont chargées depuis le vrai site (repli : fond jaune uni).
    res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Icam - Service Central d'Authentification (mock)</title>
      <style>
        * { margin: 0; box-sizing: border-box; }
        body { font-family: 'Lato', 'Segoe UI', Arial, sans-serif; }
        .split { display: flex; min-height: 100vh; }
        .left { flex: 1.7; background: #fcc300; display: none; }
        .left img { width: 100%; height: 100vh; object-fit: cover; display: block; }
        .right { flex: 1; min-width: 380px; background: #fff; border-left: 4px solid #fcc300;
                 display: flex; flex-direction: column; justify-content: center; padding: 40px 48px; }
        @media (min-width: 768px) { .left { display: block; } }
        .logo { display: block; width: 60%; max-width: 220px; margin: 0 auto 28px; }
        h1 { font-size: 17px; font-weight: 400; color: #636362; text-align: center; margin-bottom: 28px; }
        input[type=email], input[type=password] {
          width: 100%; padding: 9px 12px; margin-bottom: 12px; font-size: 14px;
          border: 1px solid #ced4da; border-radius: 4px; outline: none;
        }
        input:focus { border-color: #fcc300; box-shadow: 0 0 0 3px rgba(252,195,0,.25); }
        button {
          width: 100%; padding: 10px; font-size: 14px; font-weight: 700; color: #fff;
          background: #f39200; border: 1px solid #f39200; border-radius: 4px;
          cursor: pointer; text-transform: uppercase; letter-spacing: .5px;
        }
        button:hover { background: #fcc300; border-color: #fcc300; }
        .mock-note { margin-top: 16px; font-size: 12px; color: #636362; text-align: center; }
        .mock-badge { display: inline-block; background: #fcc300; color: #000; font-weight: 700;
                      font-size: 11px; padding: 2px 8px; border-radius: 3px; margin-bottom: 6px; }
        .footer { margin-top: 40px; text-align: center; font-size: 11px; color: #636362; }
        .footer img { height: 10px; display: block; margin: 0 auto 8px; }
      </style></head>
      <body><div class="split">
        <div class="left"><img src="https://cas.icam.fr/cas/images/logo.jpg" alt=""></div>
        <div class="right">
          <img class="logo" src="https://cas.icam.fr/cas/images/icam.png"
               alt="Icam" onerror="this.replaceWith(Object.assign(document.createElement('h2'),{textContent:'ICAM',style:'text-align:center;color:#f39200;margin-bottom:28px'}))">
          <h1>Service Central d'Authentification</h1>
          <form action="/cas/submit" method="get">
            <input type="hidden" name="service" value="${esc(service)}">
            <input name="email" type="email" required autofocus placeholder="E-mail">
            <input type="password" placeholder="Mot de passe">
            <button>Se connecter</button>
          </form>
          <p class="mock-note"><span class="mock-badge">MOCK LOCAL</span><br>
            Simulateur de cas.icam.fr pour la démo IcamTrack — le mot de passe est ignoré.</p>
          <div class="footer">
            <img src="https://cas.icam.fr/cas/images/footer.png" alt="" onerror="this.remove()">
            Mock CAS — démo locale IcamTrack
          </div>
        </div>
      </div></body></html>`)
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
