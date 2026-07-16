import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Retour du pont CAS : échange le token_hash du magic link contre une session.
export function CasCallbackPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()

  useEffect(() => {
    const tokenHash = params.get('token_hash')
    if (!tokenHash) {
      navigate('/login?cas_error=session', { replace: true })
      return
    }
    supabase.auth.verifyOtp({ type: 'email', token_hash: tokenHash }).then(({ error }) => {
      // Succès : la session est posée, LoginPage redirige selon le rôle.
      navigate(error ? '/login?cas_error=session' : '/login', { replace: true })
    })
  }, [params, navigate])

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center">
      <span className="font-mono font-bold text-sm uppercase tracking-[2px] text-muted">
        Connexion Icam en cours…
      </span>
    </div>
  )
}
