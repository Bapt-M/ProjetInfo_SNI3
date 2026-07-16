import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LoginPage } from './LoginPage'
import { AuthProvider } from '../hooks/useAuth'

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
    },
    from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn() }) }) }),
  },
}))

test('renders login form', () => {
  render(
    <MemoryRouter>
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    </MemoryRouter>
  )
  expect(screen.getAllByRole('button', { name: /se connecter/i }).length).toBeGreaterThan(0)
  expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
})

test("pas de bouton CAS sans VITE_CAS_AUTH_URL", () => {
  render(
    <MemoryRouter>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  expect(screen.queryByText(/Connexion Icam/)).not.toBeInTheDocument()
})

test('affiche le bouton CAS quand VITE_CAS_AUTH_URL est défini', () => {
  vi.stubEnv('VITE_CAS_AUTH_URL', 'http://127.0.0.1:54321/functions/v1/cas-auth')
  render(
    <MemoryRouter>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  const link = screen.getByRole('link', { name: /Connexion Icam/ })
  expect(link).toHaveAttribute('href', 'http://127.0.0.1:54321/functions/v1/cas-auth/login')
  vi.unstubAllEnvs()
})

test('affiche le message correspondant à cas_error', () => {
  vi.stubEnv('VITE_CAS_AUTH_URL', 'http://127.0.0.1:54321/functions/v1/cas-auth')
  render(
    <MemoryRouter initialEntries={['/login?cas_error=ticket']}>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  expect(screen.getByText(/ticket CAS invalide/i)).toBeInTheDocument()
  vi.unstubAllEnvs()
})
