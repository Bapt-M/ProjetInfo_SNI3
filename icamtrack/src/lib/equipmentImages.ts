// Correspondance nom de produit → vignette statique dans public/equipment/.
// Le slug doit rester identique à scripts/fetch-equipment-images.py.
export function equipmentImageUrl(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `/equipment/${slug}.jpg`
}

// Masque l'image si le fichier n'existe pas (nouveau produit sans photo).
export function hideOnError(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none'
}
