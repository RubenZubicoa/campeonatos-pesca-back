export type FilaManga = {
  participanteId: string
  puntos: number | null
  puesto: number | null
}

export type FilaFinal = {
  participanteId: string
  puestos: (number | null)[]
  suma: number | null
  puntosTotales: number | null
  puesto: number | null
}

type MangaRef = {
  id: string
  asignaciones: { participanteId: string }[]
}

type ParticipanteRef = { id: string }

export type CapturaRef = {
  participanteId: string
  mangaId: string
  longitud: number
}

/** Cada captura vale la medida al cubo más 300. */
export function puntosDeCaptura(longitud: number) {
  return redondear(longitud ** 3 + 300)
}

export function puntosDeManga(mangaId: string, participanteId: string, capturas: CapturaRef[]) {
  const total = capturas.reduce((suma, captura) => {
    if (captura.mangaId !== mangaId || captura.participanteId !== participanteId) return suma
    if (!Number.isFinite(captura.longitud) || captura.longitud <= 0) return suma
    return suma + puntosDeCaptura(captura.longitud)
  }, 0)
  return redondear(total)
}

export function clasificarManga(
  manga: MangaRef,
  participantes: ParticipanteRef[],
  capturas: CapturaRef[] = [],
): FilaManga[] {
  const ids = idsDeManga(manga, participantes)
  const filas = ids.map((participanteId) => ({
    participanteId,
    puntos: puntosDeManga(manga.id, participanteId, capturas),
    puesto: null as number | null,
  }))
  return conPuestos(filas, (fila) => fila.puntos, false)
}

export function clasificacionFinal(
  mangas: MangaRef[],
  participantes: ParticipanteRef[],
  capturas: CapturaRef[] = [],
): FilaFinal[] {
  const ids = new Set<string>()
  for (const manga of mangas) {
    for (const id of idsDeManga(manga, participantes)) ids.add(id)
  }

  const porManga = mangas.map((manga) => clasificarManga(manga, participantes, capturas))
  const filas = [...ids].map((participanteId) => {
    const puestos = porManga.map(
      (filasManga) => filasManga.find((fila) => fila.participanteId === participanteId)?.puesto ?? null,
    )
    const completa = puestos.every((puesto) => puesto !== null)
    return {
      participanteId,
      puestos,
      suma: completa ? puestos.reduce<number>((total, puesto) => total + (puesto ?? 0), 0) : null,
      puntosTotales: sumarPuntos(porManga, participanteId),
      puesto: null as number | null,
    }
  })

  return conPuestos(filas, (fila) => fila.suma, true)
}

function sumarPuntos(porManga: FilaManga[][], participanteId: string) {
  let total = 0
  for (const filas of porManga) {
    const fila = filas.find((item) => item.participanteId === participanteId)
    if (!fila) continue
    if (fila.puntos === null) return null
    total += fila.puntos
  }
  return redondear(total)
}

function redondear(valor: number) {
  return Math.round(valor * 1000) / 1000
}

function idsDeManga(manga: MangaRef, participantes: ParticipanteRef[]) {
  const asignados = [...new Set(manga.asignaciones.map((asignacion) => asignacion.participanteId))]
  return asignados.length > 0 ? asignados : participantes.map((participante) => participante.id)
}

function conPuestos<T extends { puesto: number | null }>(
  filas: T[],
  valor: (fila: T) => number | null,
  menorEsMejor: boolean,
): T[] {
  if (filas.some((fila) => valor(fila) === null)) return filas
  const ordenadas = [...filas].sort((a, b) => {
    const diferencia = (valor(a) ?? 0) - (valor(b) ?? 0)
    return menorEsMejor ? diferencia : -diferencia
  })
  let puesto = 1
  return ordenadas.map((fila, indice) => {
    if (indice > 0 && valor(fila) !== valor(ordenadas[indice - 1])) puesto = indice + 1
    return { ...fila, puesto }
  })
}
