import { describe, it, expect } from 'vitest'
import { computeTopBorrowed, computeQualityBreakdown, classifyDueDate, daysLate } from './equipmentStats'
import type { EquipmentQuality } from './types'

describe('computeTopBorrowed', () => {
  it('agrège les emprunts par équipement et trie par fréquence décroissante', () => {
    const items = [
      { equipment_id: 'a', equipment: { name: 'Arduino Uno' } },
      { equipment_id: 'b', equipment: { name: 'Raspberry Pi' } },
      { equipment_id: 'a', equipment: { name: 'Arduino Uno' } },
      { equipment_id: 'a', equipment: { name: 'Arduino Uno' } },
      { equipment_id: 'b', equipment: { name: 'Raspberry Pi' } },
    ]
    expect(computeTopBorrowed(items)).toEqual([
      { id: 'a', name: 'Arduino Uno', count: 3 },
      { id: 'b', name: 'Raspberry Pi', count: 2 },
    ])
  })

  it('agrège les unités physiques distinctes portant le même nom', () => {
    const items = [
      { equipment_id: 'a1', equipment: { name: 'Arduino Uno' } },
      { equipment_id: 'a2', equipment: { name: 'Arduino Uno' } },
      { equipment_id: 'b', equipment: { name: 'ESP32' } },
    ]
    expect(computeTopBorrowed(items)).toEqual([
      { id: 'a1', name: 'Arduino Uno', count: 2 },
      { id: 'b', name: 'ESP32', count: 1 },
    ])
  })

  it('ignore les items sans équipement assigné (demandes pending)', () => {
    const items = [
      { equipment_id: null },
      { equipment_id: 'a', equipment: { name: 'ESP32' } },
    ]
    expect(computeTopBorrowed(items)).toEqual([{ id: 'a', name: 'ESP32', count: 1 }])
  })

  it('départage les égalités par ordre alphabétique et limite le résultat', () => {
    const items = [
      { equipment_id: 'z', equipment: { name: 'Zumo' } },
      { equipment_id: 'a', equipment: { name: 'Arduino' } },
    ]
    expect(computeTopBorrowed(items, 1)).toEqual([{ id: 'a', name: 'Arduino', count: 1 }])
  })
})

describe('computeQualityBreakdown', () => {
  it('compte les équipements par qualité, avec zéros pour les qualités absentes', () => {
    const equipment: { quality: EquipmentQuality }[] = [
      { quality: 'good' }, { quality: 'good' }, { quality: 'damaged' },
    ]
    expect(computeQualityBreakdown(equipment)).toEqual({
      excellent: 0, good: 2, fair: 0, poor: 0, damaged: 1,
    })
  })
})

describe('classifyDueDate', () => {
  const today = new Date('2026-07-08T15:30:00')

  it('retourne late si la date est passée', () => {
    expect(classifyDueDate('2026-07-04', today)).toBe('late')
  })

  it("retourne soon si l'échéance est aujourd'hui ou sous 3 jours", () => {
    expect(classifyDueDate('2026-07-08', today)).toBe('soon')
    expect(classifyDueDate('2026-07-11', today)).toBe('soon')
  })

  it("retourne ok au-delà de 3 jours ou sans date", () => {
    expect(classifyDueDate('2026-07-12', today)).toBe('ok')
    expect(classifyDueDate(null, today)).toBe('ok')
  })
})

describe('daysLate', () => {
  it('compte les jours de retard', () => {
    expect(daysLate('2026-07-04', new Date('2026-07-08T09:00:00'))).toBe(4)
  })
})
