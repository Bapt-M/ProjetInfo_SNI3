import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id, due_date }: { loan_id?: string; due_date?: string } = await req.json()
    if (!loan_id || !due_date || !/^\d{4}-\d{2}-\d{2}$/.test(due_date) || Number.isNaN(Date.parse(due_date))) {
      return json({ error: 'loan_id et due_date (YYYY-MM-DD) requis' }, 400)
    }

    const { data: loan } = await supabase
      .from('loan_requests')
      .select('id, student_id, status, due_date')
      .eq('id', loan_id)
      .single()
    if (!loan || loan.status !== 'active') return json({ error: 'Emprunt actif introuvable' }, 400)

    const { error: updErr } = await supabase.from('loan_requests').update({ due_date }).eq('id', loan_id)
    if (updErr) return json({ error: updErr.message }, 500)

    const fmt = (d: string) => new Date(d).toLocaleDateString('fr-FR')
    await notify(supabase, [loan.student_id as string], {
      type: 'due_date',
      title: 'Date de retour modifiée',
      body: loan.due_date
        ? `Votre emprunt doit maintenant être rendu le ${fmt(due_date)} (au lieu du ${fmt(loan.due_date as string)}).`
        : `Votre emprunt doit être rendu le ${fmt(due_date)}.`,
      link: '/mes-demandes',
    })

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
