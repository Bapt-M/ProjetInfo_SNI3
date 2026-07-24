#!/usr/bin/env python3
"""Télécharge une photo libre de droits (Wikimedia Commons) pour chaque produit
du parc matériel, recadrée en vignette carrée 480×480 dans public/equipment/.

Produits sans résultat exploitable : placeholder généré (couleur catégorie + initiales).
Usage : python3 scripts/fetch-equipment-images.py
"""
import io
import json
import os
import re
import unicodedata
import urllib.parse
import urllib.request

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'equipment')
os.makedirs(OUT, exist_ok=True)

UA = {'User-Agent': 'IcamTrack/1.0 (projet pedagogique ICAM; contact moogus67@gmail.com)'}
SIZE = 480

# produit → requête Commons curée  (None = placeholder direct)
PRODUCTS = {
    'Petit moteur DC 5V':                ('brushed DC motor small', 'Actionneurs'),
    'Servo moteur SG90':                 ('SG90 micro servo', 'Actionneurs'),
    'Écran LCD 16x2 I2C':                ('16x2 LCD display module', 'Affichage & LEDs'),
    'Écran LCD 20x4 I2C':                ('HD44780 LCD module', 'Affichage & LEDs'),
    'LED bleue (x10)':                   ('blue light emitting diode', 'Affichage & LEDs'),
    'LED RGB (x5)':                      ('RGB LED diode', 'Affichage & LEDs'),
    'LED rouge (x10)':                   ('red light emitting diode', 'Affichage & LEDs'),
    'LED verte (x10)':                   ('green light emitting diode', 'Affichage & LEDs'),
    'Accéléromètre MPU-6050':            ('MPU-6050 module', 'Capteurs'),
    'Capteur de niveau':                 ('liquid level sensor', 'Capteurs'),
    'Capteur humidité DHT11':            ('DHT11 sensor', 'Capteurs'),
    'Capteur proximité HC-SR04':         ('HC-SR04 ultrasonic sensor', 'Capteurs'),
    'Capteur température DHT22':         ('DHT22 sensor', 'Capteurs'),
    'Indicateur de pression BMP280':     ('barometric pressure sensor breakout board', 'Capteurs'),
    'Photodétecteur LDR':                ('photoresistor LDR', 'Capteurs'),
    'Breadboard 830 points':             ('solderless breadboard', 'Connectique & Prototypage'),
    'Câble alimentation USB-A/B':        ('USB type B cable', 'Connectique & Prototypage'),
    'Câble alimentation USB-C':          ('USB-C cable', 'Connectique & Prototypage'),
    'Kit câbles Breadboard (F-F)':       ('breadboard jumper wires', 'Connectique & Prototypage'),
    'Kit câbles Breadboard (M-F)':       ('jumper wires male female', 'Connectique & Prototypage'),
    'Kit câbles Breadboard (M-M)':       ('dupont jumper cables breadboard', 'Connectique & Prototypage'),
    'Kit connecteurs Dupont':            ('dupont connector pins', 'Connectique & Prototypage'),
    'Kit connecteurs JST':               ('JST connector', 'Connectique & Prototypage'),
    'Kit condensateurs (x50)':           ('electrolytic capacitors', 'Électronique passive'),
    'Kit diodes 1N4007 (x20)':           ('1N4007 diode', 'Électronique passive'),
    'Kit résistances (x100)':            ('carbon film resistors', 'Électronique passive'),
    'Potentiomètre 10kΩ':                ('rotary potentiometer', 'Électronique passive'),
    'Transistor NPN 2N2222 (x10)':       ('2N2222 transistor TO-92', 'Électronique passive'),
    'Kit RFID RC522 (lecteur + cartes)': ('RFID RC522 module', 'Identification'),
    'Lecteur code à barres USB':         ('handheld barcode scanner', 'Identification'),
    'Boutons poussoirs (x10)':           ('tactile push button switch', 'Interfaces utilisateur'),
    'Arduino Uno R3':                    ('Arduino Uno R3', 'Microcontrôleurs & SBC'),
    'Clavier USB':                       ('USB computer keyboard', 'Microcontrôleurs & SBC'),
    'Écran HDMI':                        ('computer LCD monitor', 'Microcontrôleurs & SBC'),
    'ESP32':                             ('ESP32 development board', 'Microcontrôleurs & SBC'),
    'ESP8266':                           ('ESP8266 NodeMCU', 'Microcontrôleurs & SBC'),
    'Kit Raspberry Pi 5':                ('Raspberry Pi 5', 'Microcontrôleurs & SBC'),
    'PiCam v3':                          ('Raspberry Pi camera module', 'Microcontrôleurs & SBC'),
    'Souris USB':                        ('optical computer mouse', 'Microcontrôleurs & SBC'),
    'Routeur Cisco C1300':               ('Cisco Catalyst switch', 'Réseau'),
    'Tablette Android':                  ('Android tablet computer', 'Tablettes & Périphériques'),
}

CAT_COLORS = {
    'Actionneurs': '#E0531E', 'Affichage & LEDs': '#F6BE54', 'Capteurs': '#2E9E5C',
    'Connectique & Prototypage': '#B26F08', 'Électronique passive': '#A85A1E',
    'Identification': '#EF9A1E', 'Interfaces utilisateur': '#6E675E',
    'Microcontrôleurs & SBC': '#1A1714', 'Réseau': '#0E7490', 'Tablettes & Périphériques': '#7C3AED',
}


def slug(name: str) -> str:
    """Doit rester identique à src/lib/equipmentImages.ts"""
    n = unicodedata.normalize('NFD', name)
    n = ''.join(c for c in n if not unicodedata.combining(c)).lower()
    n = re.sub(r'[^a-z0-9]+', '-', n)
    return n.strip('-')


def commons_search(query: str):
    """Retourne l'URL du thumbnail 640px du meilleur résultat Commons (jpg/png)."""
    params = urllib.parse.urlencode({
        'action': 'query', 'format': 'json', 'generator': 'search',
        'gsrsearch': f'filetype:bitmap {query}', 'gsrnamespace': 6, 'gsrlimit': 8,
        'prop': 'imageinfo', 'iiprop': 'url|mime|size', 'iiurlwidth': 640,
    })
    req = urllib.request.Request(f'https://commons.wikimedia.org/w/api.php?{params}', headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    pages = sorted((data.get('query', {}).get('pages', {}) or {}).values(),
                   key=lambda p: p.get('index', 99))
    for p in pages:
        info = (p.get('imageinfo') or [{}])[0]
        if info.get('mime') in ('image/jpeg', 'image/png') and info.get('width', 0) >= 300:
            return info.get('thumburl') or info.get('url')
    return None


def save_square(img: Image.Image, path: str):
    img = img.convert('RGB')
    w, h = img.size
    side = min(w, h)
    img = img.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2))
    img = img.resize((SIZE, SIZE), Image.LANCZOS)
    img.save(path, 'JPEG', quality=84)


def placeholder(name: str, category: str, path: str):
    img = Image.new('RGB', (SIZE, SIZE), '#FAF7F2')
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, SIZE, 14], fill=CAT_COLORS.get(category, '#EF9A1E'))
    d.rectangle([0, 0, SIZE - 1, SIZE - 1], outline='#1A1714', width=4)
    initials = ''.join(w[0] for w in re.findall(r'[A-Za-z0-9]+', name)[:3]).upper()
    try:
        f_big = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 120)
        f_sml = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 26)
    except OSError:
        f_big = f_sml = ImageFont.load_default()
    d.text((SIZE / 2, SIZE / 2 - 30), initials, fill='#1A1714', font=f_big, anchor='mm')
    d.text((SIZE / 2, SIZE - 70), name[:34], fill='#6E675E', font=f_sml, anchor='mm')
    img.save(path, 'JPEG', quality=90)


ok, fallback = [], []
for name, (query, category) in PRODUCTS.items():
    path = os.path.join(OUT, slug(name) + '.jpg')
    try:
        url = commons_search(query) if query else None
        if url:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                save_square(Image.open(io.BytesIO(r.read())), path)
            ok.append(name)
            print(f'✓ {name}')
            continue
    except Exception as e:  # noqa: BLE001 — un échec réseau ne doit pas stopper le lot
        print(f'! {name}: {e}')
    placeholder(name, category, path)
    fallback.append(name)
    print(f'◌ {name} → placeholder')

print(f'\n{len(ok)} photos · {len(fallback)} placeholders / {len(PRODUCTS)} produits')
if fallback:
    print('placeholders:', ', '.join(fallback))
