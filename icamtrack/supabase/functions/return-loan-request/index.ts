import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'
import { validateReturn } from '../_shared/fulfillment.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const QUALITIES = ['excellent', 'good', 'fair', 'poor', 'damaged']

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id, items: entries }:
      { loan_id: string; items: { loan_item_id: string; quality: string; returned: boolean }[] } = await req.json()

    const { data: loan } = await supabase.from('loan_requests')
      .select('id, status, student_id').eq('id', loan_id).single()
    if (!loan || loan.status !== 'active') return json({ error: 'Emprunt non actif' }, 409)

    const { data: items } = await supabase.from('loan_items')
      .select('id, equipment_id').eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Emprunt vide' }, 400)

    const validation = validateReturn(items.map(i => i.id as string), entries)
    if (!validation.ok) return json({ error: validation.error }, 400)

    const now = new Date().toISOString()
    const byId = new Map(items.map(i => [i.id as string, i]))
    for (const e of entries) {
      const it = byId.get(e.loan_item_id)!
      if (e.returned) {
        const quality = QUALITIES.includes(e.quality) ? e.quality : 'good'
        if (it.equipment_id) await supabase.from('equipment').update({ status: 'available', quality }).eq('id', it.equipment_id)
        await supabase.from('loan_items').update({ returned_at: now }).eq('id', it.id)
      } else {
        if (it.equipment_id) await supabase.from('equipment').update({ status: 'unavailable' }).eq('id', it.equipment_id)
      }
    }

    await supabase.from('loan_requests').update({ status: 'closed', closed_at: now }).eq('id', loan_id)
    await notify(supabase, [loan.student_id as string], {
      type: 'returned',
      title: 'Emprunt clôturé',
      body: 'Votre emprunt a été clôturé : le matériel est marqué comme rendu.',
      link: '/historique',
    })

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
