import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify, adminIds } from '../_shared/notify.ts'
import { pickUnits } from '../_shared/allocate.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface RequestBody {
  items: Array<{ equipment_name: string; category_id: string; quantity: number }>
  due_date?: string
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: { user }, error: authError } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    )
    if (authError || !user) return new Response('Unauthorized', { status: 401 })

    const { items, due_date }: RequestBody = await req.json()

    if (!items?.length) {
      return new Response(
        JSON.stringify({ error: 'Au moins un article requis' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Choisit les unités physiques demandées (échec complet si stock insuffisant)
    const categoryIds = [...new Set(items.map(i => i.category_id))]
    const { data: units } = await supabase
      .from('equipment')
      .select('id, name, category_id, status')
      .in('category_id', categoryIds)

    const picked = pickUnits(items, units ?? [])
    if (!picked.ok) {
      return new Response(
        JSON.stringify({ error: picked.error }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create loan request
    const { data: loan, error: loanErr } = await supabase
      .from('loan_requests')
      .insert({ student_id: user.id, due_date: due_date ?? null })
      .select()
      .single()

    if (loanErr) throw loanErr

    // 1 loan_item par unité physique choisie (les unités restent "available"
    // tant que la demande n'est pas validée)
    const unitById = new Map((units ?? []).map(u => [u.id, u]))
    const loanItems = picked.unitIds.map(id => ({
      loan_id: loan.id,
      category_id: unitById.get(id)!.category_id,
      equipment_id: id,
    }))

    const { error: itemsErr } = await supabase.from('loan_items').insert(loanItems)
    if (itemsErr) throw itemsErr

    // Notifie les admins de la nouvelle demande
    const { data: profile } = await supabase
      .from('profiles').select('full_name').eq('id', user.id).single()
    await notify(supabase, await adminIds(supabase), {
      type: 'request',
      title: 'Nouvelle demande d\'emprunt',
      body: `${profile?.full_name || 'Un étudiant'} a soumis une demande d'emprunt.`,
      link: '/admin/demandes',
    })

    return new Response(
      JSON.stringify({ id: loan.id }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
