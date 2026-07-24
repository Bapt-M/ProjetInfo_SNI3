import { describe, it, expect } from 'vitest'
import { equipmentImageUrl } from './equipmentImages'

describe('equipmentImageUrl', () => {
  it('translitère accents, majuscules et symboles comme le script Python', () => {
    expect(equipmentImageUrl('Écran LCD 16x2 I2C')).toBe('/equipment/ecran-lcd-16x2-i2c.jpg')
    expect(equipmentImageUrl('Potentiomètre 10kΩ')).toBe('/equipment/potentiometre-10k.jpg')
    expect(equipmentImageUrl('Kit RFID RC522 (lecteur + cartes)')).toBe('/equipment/kit-rfid-rc522-lecteur-cartes.jpg')
    expect(equipmentImageUrl('LED bleue (x10)')).toBe('/equipment/led-bleue-x10.jpg')
  })
})
