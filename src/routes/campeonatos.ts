import { Router, type Request, type Response } from 'express'
import { Captura } from '../models/Captura.js'
import { CapturaPequena } from '../models/CapturaPequena.js'
import { Controls } from '../models/Controls.js'
import { Manga } from '../models/Manga.js'
import { Participante } from '../models/Participante.js'
import { Sector } from '../models/Sector.js'
import { Tramo } from '../models/Tramo.js'
import { exigirCampeonato } from '../middleware/campeonato.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { crearId, crearIdAcceso, idDesdeNombre } from '../utils/ids.js'
import { dniValido, normalizarDni } from '../utils/dni.js'
import { HttpError } from '../utils/httpError.js'
import {
  booleano,
  cuerpo,
  fechaHora,
  fechaNacimiento,
  identificadorCampeonato,
  numeroFinito,
  parametro,
  rangoHorario,
  textoObligatorio,
} from '../utils/validar.js'
import { asignarManga, asignarMangaPermitiendoRepeticion, type Asignacion } from '../services/asignacion.js'
import { asignarControles, horaDeControl } from '../services/controles.js'
import { clasificacionFinal, clasificarManga } from '../services/clasificacion.js'
import { Campeonato } from '../models/Campeonato.js'

export const campeonatosRouter = Router()

campeonatosRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const campeonatos = await Campeonato.find().sort({ fecha: 1, nombre: 1 })
    res.json(campeonatos)
  }),
)

campeonatosRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const datos = cuerpo(req.body)
    const nombre = textoObligatorio(datos.nombre, 'Indica el nombre del campeonato.')
    const fecha = textoObligatorio(datos.fecha, 'Indica la fecha del campeonato.')
    const lugar = textoObligatorio(datos.lugar, 'Indica el lugar del campeonato.')
    const medidaMinima = numeroFinito(datos.medidaMinima, 'Indica la medida mínima.')
    const puntosT = numeroFinito(datos.puntosT, 'Indica los puntos T.')
    const duos = booleano(datos.duos, 'Indica si el campeonato es de dúos.')
    const id =
      datos.id === undefined
        ? await idLibre(idDesdeNombre(nombre))
        : identificadorCampeonato(textoObligatorio(datos.id, 'El identificador no es válido.'))
    const campeonato = await Campeonato.create({ id, nombre, fecha, lugar, medidaMinima, puntosT, duos })
    res.status(201).json(campeonato)
  }),
)

campeonatosRouter.get(
  '/:campeonatoId',
  asyncHandler(async (req, res) => {
    res.json(await buscarCampeonato(parametro(req.params.campeonatoId)))
  }),
)

campeonatosRouter.patch(
  '/:campeonatoId',
  asyncHandler(async (req, res) => {
    const campeonato = await buscarCampeonato(parametro(req.params.campeonatoId))
    const datos = cuerpo(req.body)
    if ('id' in datos) throw new HttpError(400, 'El identificador no se puede cambiar.')
    if (datos.nombre !== undefined) {
      campeonato.nombre = textoObligatorio(datos.nombre, 'Indica el nombre del campeonato.')
    }
    if (datos.fecha !== undefined) {
      campeonato.fecha = textoObligatorio(datos.fecha, 'Indica la fecha del campeonato.')
    }
    if (datos.lugar !== undefined) {
      campeonato.lugar = textoObligatorio(datos.lugar, 'Indica el lugar del campeonato.')
    }
    if (datos.medidaMinima !== undefined) {
      campeonato.medidaMinima = numeroFinito(datos.medidaMinima, 'Indica la medida mínima.')
    }
    if (datos.puntosT !== undefined) {
      campeonato.puntosT = numeroFinito(datos.puntosT, 'Indica los puntos T.')
    }
    if (datos.duos !== undefined) {
      campeonato.duos = booleano(datos.duos, 'Indica si el campeonato es de dúos.')
    }
    if (!campeonato.isModified()) throw new HttpError(400, 'No hay cambios.')
    await campeonato.save()
    res.json(campeonato)
  }),
)

campeonatosRouter.delete(
  '/:campeonatoId',
  asyncHandler(async (req, res) => {
    const campeonatoId = parametro(req.params.campeonatoId)
    const campeonato = await buscarCampeonato(campeonatoId)
    await Promise.all([
      Participante.deleteMany({ campeonatoId }),
      Sector.deleteMany({ campeonatoId }),
      Tramo.deleteMany({ campeonatoId }),
      Manga.deleteMany({ campeonatoId }),
      Captura.deleteMany({ campeonatoId }),
      CapturaPequena.deleteMany({ campeonatoId }),
      Controls.deleteMany({ campeonatoId }),
    ])
    await campeonato.deleteOne()
    res.status(204).send()
  }),
)

const recursos = Router({ mergeParams: true })
recursos.use(exigirCampeonato)
recursos.use('/participantes', participantesRouter())
recursos.use(escenarioRouter())
recursos.use('/mangas', mangasRouter())
recursos.use('/capturas', capturasRouter())
recursos.use('/capturas-pequenas', capturasPequenasRouter())
recursos.use('/controls', controlsRouter())
recursos.get('/clasificacion', asyncHandler(clasificacion))
campeonatosRouter.use('/:campeonatoId', recursos)

function participantesRouter() {
  const router = Router({ mergeParams: true })

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const participantes = await Participante.find({ campeonatoId: parametro(req.params.campeonatoId) }).sort({
        createdAt: 1,
      })
      res.json(participantes)
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const nombre = textoObligatorio(datos.nombre, 'Completa nombre, fecha de nacimiento y DNI.')
      const nacimiento = fechaNacimiento(datos.fechaNacimiento)
      const dni = normalizarDni(textoObligatorio(datos.dni, 'Completa nombre, fecha de nacimiento y DNI.'))
      if (!dniValido(dni)) throw new HttpError(400, 'El DNI o NIE no es válido.')

      const ocupados = await Participante.distinct('id')
      for (let intento = 0; intento < 5; intento += 1) {
        try {
          const participante = await Participante.create({
            id: crearIdAcceso(ocupados),
            campeonatoId,
            nombre,
            fechaNacimiento: nacimiento,
            dni,
          })
          res.status(201).json(participante)
          return
        } catch (error) {
          if (!esClave(error, 'id') || intento === 4) throw error
        }
      }
    }),
  )

  router.delete(
    '/:participanteId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const participanteId = parametro(req.params.participanteId)
      const borrado = await Participante.findOneAndDelete({ id: participanteId, campeonatoId })
      if (!borrado) throw new HttpError(404, 'Participante no encontrado.')
      res.status(204).send()
    }),
  )

  return router
}

function escenarioRouter() {
  const router = Router({ mergeParams: true })

  router.get(
    '/escenario',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const [sectores, tramos] = await Promise.all([
        Sector.find({ campeonatoId }).sort({ createdAt: 1 }),
        Tramo.find({ campeonatoId }).sort({ createdAt: 1 }),
      ])
      res.json({ sectores, tramos })
    }),
  )

  router.post(
    '/sectores',
    asyncHandler(async (req, res) => {
      const datos = cuerpo(req.body)
      const sector = await Sector.create({
        id: crearId(),
        campeonatoId: parametro(req.params.campeonatoId),
        nombre: textoObligatorio(datos.nombre, 'Indica el nombre del sector.'),
      })
      res.status(201).json(sector)
    }),
  )

  router.delete(
    '/sectores/:sectorId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const sectorId = parametro(req.params.sectorId)
      const borrado = await Sector.findOneAndDelete({ id: sectorId, campeonatoId })
      if (!borrado) throw new HttpError(404, 'Sector no encontrado.')
      await Tramo.updateMany({ campeonatoId, sectorId }, { $set: { sectorId: null } })
      res.status(204).send()
    }),
  )

  router.post(
    '/tramos',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const sectorId = textoObligatorio(datos.sectorId, 'Elige un sector para el tramo.')
      await exigirSector(campeonatoId, sectorId)
      const latitud = numeroFinito(datos.latitud, 'Indica la latitud del tramo.')
      const longitud = numeroFinito(datos.longitud, 'Indica la longitud del tramo.')
      const tramo = await Tramo.create({
        id: crearId(),
        campeonatoId,
        nombre: textoObligatorio(datos.nombre, 'Indica el nombre del tramo.'),
        sectorId,
        latitud,
        longitud,
      })
      res.status(201).json(tramo)
    }),
  )

  router.patch(
    '/tramos/:tramoId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const tramo = await Tramo.findOne({ id: parametro(req.params.tramoId), campeonatoId })
      if (!tramo) throw new HttpError(404, 'Tramo no encontrado.')
      const datos = cuerpo(req.body)
      if (!('sectorId' in datos)) throw new HttpError(400, 'Indica el sector del tramo.')
      const sectorId = datos.sectorId === null || datos.sectorId === '' ? null : textoObligatorio(datos.sectorId, 'El sector no es válido.')
      if (sectorId) await exigirSector(campeonatoId, sectorId)
      tramo.sectorId = sectorId
      await tramo.save()
      res.json(tramo)
    }),
  )

  router.delete(
    '/tramos/:tramoId',
    asyncHandler(async (req, res) => {
      const borrado = await Tramo.findOneAndDelete({
        id: parametro(req.params.tramoId),
        campeonatoId: parametro(req.params.campeonatoId),
      })
      if (!borrado) throw new HttpError(404, 'Tramo no encontrado.')
      res.status(204).send()
    }),
  )

  return router
}

function mangasRouter() {
  const router = Router({ mergeParams: true })

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const mangas = await Manga.find({ campeonatoId: parametro(req.params.campeonatoId) }).sort({ orden: 1 })
      res.json(mangas)
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const nombre = textoObligatorio(datos.nombre, 'Indica el nombre y las dos franjas horarias.')
      if (!Array.isArray(datos.rangos) || datos.rangos.length !== 2) {
        throw new HttpError(400, 'Indica el nombre y las dos franjas horarias.')
      }
      const rangos = [
        rangoHorario(datos.rangos[0], 'La primera franja'),
        rangoHorario(datos.rangos[1], 'La segunda franja'),
      ] as const
      const permitirRepeticion =
        datos.permitirRepeticion === undefined
          ? false
          : booleano(datos.permitirRepeticion, 'permitirRepeticion tiene que ser verdadero o falso.')
      const openAt = datos.openAt === undefined ? null : fechaOpcional(datos.openAt)
      const closeAt = datos.closeAt === undefined ? null : fechaOpcional(datos.closeAt)
      exigirCierrePosterior(openAt, closeAt)

      const [participantes, sectores, tramos, mangas] = await Promise.all([
        Participante.find({ campeonatoId }).sort({ createdAt: 1 }),
        Sector.find({ campeonatoId }),
        Tramo.find({ campeonatoId }),
        Manga.find({ campeonatoId }).sort({ orden: 1 }),
      ])
      const anteriores = mangas.map((manga) => ({
        asignaciones: manga.asignaciones.map(asignacionPlana),
      }))
      const estricta = asignarManga(participantes, sectores, tramos, anteriores)
      let asignaciones: Asignacion[]
      if (estricta.ok) {
        asignaciones = estricta.asignaciones
      } else if (!permitirRepeticion) {
        throw new HttpError(409, estricta.error, { requiereConfirmacion: true })
      } else {
        const flexible = asignarMangaPermitiendoRepeticion(participantes, sectores, tramos, anteriores)
        if (!flexible.ok) throw new HttpError(400, flexible.error)
        asignaciones = flexible.asignaciones
      }

      const manga = await Manga.create({
        id: crearId(),
        campeonatoId,
        orden: (mangas.at(-1)?.orden ?? -1) + 1,
        nombre,
        rangos: [...rangos],
        asignaciones,
        visibleParaParticipantes: false,
        openAt,
        closeAt,
      })
      res.status(201).json(manga)
    }),
  )

  router.patch(
    '/:mangaId',
    asyncHandler(async (req, res) => {
      const manga = await Manga.findOne({
        id: parametro(req.params.mangaId),
        campeonatoId: parametro(req.params.campeonatoId),
      })
      if (!manga) throw new HttpError(404, 'Manga no encontrada.')
      const datos = cuerpo(req.body)
      const campeonatoId = parametro(req.params.campeonatoId)
      if (datos.visibleParaParticipantes !== undefined) {
        manga.visibleParaParticipantes = booleano(
          datos.visibleParaParticipantes,
          'Indica si la manga es visible para los participantes.',
        )
      }
      if (datos.nombre !== undefined) {
        manga.nombre = textoObligatorio(datos.nombre, 'Indica el nombre de la manga.')
      }
      if (datos.rangos !== undefined) {
        if (!Array.isArray(datos.rangos) || datos.rangos.length !== 2) {
          throw new HttpError(400, 'Indica las dos franjas horarias.')
        }
        manga.rangos = [
          rangoHorario(datos.rangos[0], 'La primera franja'),
          rangoHorario(datos.rangos[1], 'La segunda franja'),
        ]
        manga.markModified('rangos')
      }
      if (datos.participanteId !== undefined && (datos.openAt !== undefined || datos.closeAt !== undefined)) {
        const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
        const actual = manga.asignaciones.find(
          (item: { participanteId: string }) => item.participanteId === participanteId,
        )
        if (!actual) throw new HttpError(400, 'Ese participante no está en esta manga.')
        if (datos.openAt !== undefined) actual.openAt = fechaOpcional(datos.openAt)
        if (datos.closeAt !== undefined) actual.closeAt = fechaOpcional(datos.closeAt)
        exigirCierrePosterior(actual.openAt, actual.closeAt)
        manga.markModified('asignaciones')
      } else {
        if (datos.openAt !== undefined) manga.openAt = fechaOpcional(datos.openAt)
        if (datos.closeAt !== undefined) manga.closeAt = fechaOpcional(datos.closeAt)
        exigirCierrePosterior(manga.openAt, manga.closeAt)
      }
      const asignacionCambiada = datos.asignacion === undefined ? false : await aplicarAsignacion(campeonatoId, manga, datos.asignacion)
      if (!manga.isModified()) throw new HttpError(400, 'No hay cambios.')
      await manga.save()
      if (asignacionCambiada) await Controls.deleteMany({ campeonatoId, mangaId: manga.id })
      res.json(manga)
    }),
  )

  router.delete(
    '/:mangaId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const mangaId = parametro(req.params.mangaId)
      const ultima = await Manga.findOne({ campeonatoId }).sort({ orden: -1 })
      if (!ultima || ultima.id !== mangaId) {
        throw new HttpError(409, 'Solo se puede quitar la última manga.')
      }
      await Controls.deleteMany({ campeonatoId, mangaId })
      await ultima.deleteOne()
      res.status(204).send()
    }),
  )

  return router
}

async function aplicarAsignacion(
  campeonatoId: string,
  manga: { asignaciones: { participanteId: string; tramoId: string; sectorId: string; turno: number }[]; markModified: (ruta: string) => void },
  valor: unknown,
) {
  const datos = cuerpo(valor)
  const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
  const tramoId = textoObligatorio(datos.tramoId, 'Indica el tramo.')
  if (datos.turno !== 1 && datos.turno !== 2) {
    throw new HttpError(400, 'Indica si pesca en la primera o en la segunda franja.')
  }
  const turno = datos.turno
  const actual = manga.asignaciones.find((item) => item.participanteId === participanteId)
  if (!actual) throw new HttpError(400, 'Ese participante no está en esta manga.')
  const tramo = await Tramo.findOne({ id: tramoId, campeonatoId })
  if (!tramo) throw new HttpError(400, 'Ese tramo no pertenece a este campeonato.')
  if (!tramo.sectorId) throw new HttpError(400, 'Ese tramo no tiene sector.')
  const ocupado = manga.asignaciones.some(
    (item) => item.participanteId !== participanteId && item.turno === turno && item.tramoId === tramoId,
  )
  if (ocupado) throw new HttpError(400, 'Ese tramo ya se pesca en esa franja.')
  if (actual.tramoId === tramoId && actual.turno === turno && actual.sectorId === tramo.sectorId) return false
  actual.tramoId = tramoId
  actual.sectorId = tramo.sectorId
  actual.turno = turno
  manga.markModified('asignaciones')
  return true
}

function capturasRouter() {
  const router = Router({ mergeParams: true })

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const filtro: Record<string, string> = { campeonatoId: parametro(req.params.campeonatoId) }
      if (typeof req.query.participanteId === 'string' && req.query.participanteId) {
        filtro.participanteId = req.query.participanteId
      }
      if (typeof req.query.mangaId === 'string' && req.query.mangaId) {
        filtro.mangaId = req.query.mangaId
      }
      const capturas = await Captura.find(filtro).sort({ fechaHora: 1, id: 1 })
      res.json(capturas)
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
      const mangaId = textoObligatorio(datos.mangaId, 'Indica la manga.')
      await exigirParticipanteYManga(campeonatoId, participanteId, mangaId)
      const captura = await Captura.create({
        id: crearId(),
        campeonatoId,
        participanteId,
        mangaId,
        longitud: longitudCaptura(datos.longitud),
        fechaHora: fechaHora(datos.fechaHora),
      })
      res.status(201).json(captura)
    }),
  )

  router.patch(
    '/:capturaId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const captura = await Captura.findOne({ id: parametro(req.params.capturaId), campeonatoId })
      if (!captura) throw new HttpError(404, 'Captura no encontrada.')
      const datos = cuerpo(req.body)
      if (datos.longitud !== undefined) captura.longitud = longitudCaptura(datos.longitud)
      if (datos.fechaHora !== undefined) captura.fechaHora = fechaHora(datos.fechaHora)
      if (datos.mangaId !== undefined) {
        const mangaId = textoObligatorio(datos.mangaId, 'Indica la manga.')
        const manga = await Manga.findOne({ id: mangaId, campeonatoId })
        if (!manga) throw new HttpError(400, 'Esa manga no pertenece a este campeonato.')
        captura.mangaId = mangaId
      }
      if (!captura.isModified()) throw new HttpError(400, 'No hay cambios.')
      await captura.save()
      res.json(captura)
    }),
  )

  router.delete(
    '/:capturaId',
    asyncHandler(async (req, res) => {
      const borrado = await Captura.findOneAndDelete({
        id: parametro(req.params.capturaId),
        campeonatoId: parametro(req.params.campeonatoId),
      })
      if (!borrado) throw new HttpError(404, 'Captura no encontrada.')
      res.status(204).send()
    }),
  )

  return router
}

function capturasPequenasRouter() {
  const router = Router({ mergeParams: true })

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const filtro: Record<string, string> = { campeonatoId: parametro(req.params.campeonatoId) }
      if (typeof req.query.participanteId === 'string' && req.query.participanteId) {
        filtro.participanteId = req.query.participanteId
      }
      if (typeof req.query.mangaId === 'string' && req.query.mangaId) {
        filtro.mangaId = req.query.mangaId
      }
      const capturas = await CapturaPequena.find(filtro).sort({ fechaHora: 1, id: 1 })
      res.json(capturas)
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
      const mangaId = textoObligatorio(datos.mangaId, 'Indica la manga.')
      await exigirParticipanteYManga(campeonatoId, participanteId, mangaId)
      const captura = await CapturaPequena.create({
        id: crearId(),
        campeonatoId,
        participanteId,
        mangaId,
        fechaHora: fechaHora(datos.fechaHora),
      })
      res.status(201).json(captura)
    }),
  )

  router.patch(
    '/:capturaId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const captura = await CapturaPequena.findOne({
        id: parametro(req.params.capturaId),
        campeonatoId,
      })
      if (!captura) throw new HttpError(404, 'Captura pequeña no encontrada.')
      const datos = cuerpo(req.body)
      if (datos.fechaHora !== undefined) captura.fechaHora = fechaHora(datos.fechaHora)
      if (!captura.isModified()) throw new HttpError(400, 'No hay cambios.')
      await captura.save()
      res.json(captura)
    }),
  )

  router.delete(
    '/:capturaId',
    asyncHandler(async (req, res) => {
      const borrado = await CapturaPequena.findOneAndDelete({
        id: parametro(req.params.capturaId),
        campeonatoId: parametro(req.params.campeonatoId),
      })
      if (!borrado) throw new HttpError(404, 'Captura pequeña no encontrada.')
      res.status(204).send()
    }),
  )

  return router
}

function controlsRouter() {
  const router = Router({ mergeParams: true })

  router.post(
    '/generar',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const mangaId = textoObligatorio(cuerpo(req.body).mangaId, 'Indica la manga.')
      const [manga, tramos] = await Promise.all([
        Manga.findOne({ id: mangaId, campeonatoId }),
        Tramo.find({ campeonatoId }),
      ])
      if (!manga) throw new HttpError(404, 'Manga no encontrada.')
      if (manga.asignaciones.length === 0) {
        throw new HttpError(400, 'Esta manga no tiene participantes asignados.')
      }
      let propuestas
      try {
        propuestas = asignarControles(
          manga.asignaciones.map((asignacion: { participanteId: string; tramoId: string; turno: number }) => ({
            participanteId: asignacion.participanteId,
            tramoId: asignacion.tramoId,
            turno: asignacion.turno === 2 ? 2 : 1,
          })),
          tramos.map((tramo) => ({
            id: tramo.id,
            nombre: tramo.nombre,
            sectorId: tramo.sectorId,
          })),
        )
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'No se han podido asignar los controles.')
      }
      await Controls.deleteMany({ campeonatoId, mangaId })
      const creados = await Controls.create(
        propuestas.map((propuesta) => ({
          id: crearId(),
          campeonatoId,
          mangaId,
          ...propuesta,
        })),
      )
      res.status(201).json(creados)
    }),
  )

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const filtro: Record<string, string> = { campeonatoId: parametro(req.params.campeonatoId) }
      if (typeof req.query.participanteId === 'string' && req.query.participanteId) {
        filtro.participanteId = req.query.participanteId
      }
      if (typeof req.query.mangaId === 'string' && req.query.mangaId) {
        filtro.mangaId = req.query.mangaId
      }
      const controls = await Controls.find(filtro).sort({ createdAt: 1, id: 1 })
      res.json(controls)
    }),
  )

  router.get(
    '/:controlId',
    asyncHandler(async (req, res) => {
      const control = await buscarControl(parametro(req.params.campeonatoId), parametro(req.params.controlId))
      res.json(control)
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const datos = cuerpo(req.body)
      const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
      const mangaId = textoObligatorio(datos.mangaId, 'Indica la manga.')
      const control = textoObligatorio(datos.control, 'Indica el control.')
      const tramo = textoObligatorio(datos.tramo, 'Indica el tramo.')
      await exigirParticipanteYManga(campeonatoId, participanteId, mangaId)
      await exigirControlPescado(campeonatoId, mangaId, participanteId, control)
      const creado = await Controls.create({
        id: crearId(),
        campeonatoId,
        participanteId,
        mangaId,
        control,
        tramo,
      })
      res.status(201).json(creado)
    }),
  )

  router.patch(
    '/:controlId',
    asyncHandler(async (req, res) => {
      const campeonatoId = parametro(req.params.campeonatoId)
      const documento = await buscarControl(campeonatoId, parametro(req.params.controlId))
      const datos = cuerpo(req.body)
      if (datos.control !== undefined) {
        documento.control = textoObligatorio(datos.control, 'Indica el control.')
      }
      if (datos.tramo !== undefined) {
        documento.tramo = textoObligatorio(datos.tramo, 'Indica el tramo.')
      }
      if (datos.participanteId !== undefined) {
        const participanteId = textoObligatorio(datos.participanteId, 'Indica el participante.')
        const participante = await Participante.exists({ id: participanteId, campeonatoId })
        if (!participante) throw new HttpError(400, 'Ese participante no está inscrito en este campeonato.')
        documento.participanteId = participanteId
      }
      if (datos.mangaId !== undefined) {
        const mangaId = textoObligatorio(datos.mangaId, 'Indica la manga.')
        const manga = await Manga.exists({ id: mangaId, campeonatoId })
        if (!manga) throw new HttpError(400, 'Esa manga no pertenece a este campeonato.')
        documento.mangaId = mangaId
      }
      if (!documento.isModified()) throw new HttpError(400, 'No hay cambios.')
      await exigirControlPescado(campeonatoId, documento.mangaId, documento.participanteId, documento.control)
      await documento.save()
      res.json(documento)
    }),
  )

  router.delete(
    '/:controlId',
    asyncHandler(async (req, res) => {
      const borrado = await Controls.findOneAndDelete({
        id: parametro(req.params.controlId),
        campeonatoId: parametro(req.params.campeonatoId),
      })
      if (!borrado) throw new HttpError(404, 'Control no encontrado.')
      res.status(204).send()
    }),
  )

  return router
}

async function exigirControlPescado(campeonatoId: string, mangaId: string, participanteId: string, control: string) {
  const manga = await Manga.findOne({ id: mangaId, campeonatoId })
  if (!manga) throw new HttpError(400, 'Esa manga no pertenece a este campeonato.')
  const asignacion = manga.asignaciones.find(
    (item: { participanteId: string; turno: number }) => item.participanteId === participanteId,
  )
  if (!asignacion) throw new HttpError(400, 'Ese participante no está en esta manga.')
  const hora = horaDeControl(asignacion.turno === 2 ? 2 : 1)
  const ids = manga.asignaciones
    .filter((item: { turno: number }) => item.turno === hora)
    .map((item: { tramoId: string }) => item.tramoId)
  const tramos = await Tramo.find({ campeonatoId, id: { $in: ids } })
  if (!tramos.some((tramo) => tramo.nombre === control)) {
    throw new HttpError(400, 'Ese tramo no se pesca en la hora del control.')
  }
}

async function buscarControl(campeonatoId: string, controlId: string) {
  const control = await Controls.findOne({ id: controlId, campeonatoId })
  if (!control) throw new HttpError(404, 'Control no encontrado.')
  return control
}

async function clasificacion(req: Request, res: Response) {
  const campeonatoId = parametro(req.params.campeonatoId)
  const [participantes, mangas, capturas, pequenas, campeonato] = await Promise.all([
    Participante.find({ campeonatoId }).sort({ createdAt: 1 }),
    Manga.find({ campeonatoId }).sort({ orden: 1 }),
    Captura.find({ campeonatoId }),
    CapturaPequena.find({ campeonatoId }),
    Campeonato.findOne({ id: campeonatoId }),
  ])
  const nombres = new Map(participantes.map((participante) => [participante.id, participante.nombre]))
  const puntosT = campeonato?.puntosT ?? 0
  const capturasPlanas = capturas.map((captura) => ({
    participanteId: captura.participanteId,
    mangaId: captura.mangaId,
    longitud: captura.longitud,
  }))
  const pequenasPlanas = pequenas.map((captura) => ({
    participanteId: captura.participanteId,
    mangaId: captura.mangaId,
  }))
  const mangasPlanas = mangas.map((manga) => ({
    id: manga.id,
    asignaciones: manga.asignaciones.map((asignacion: { participanteId: string }) => ({
      participanteId: asignacion.participanteId,
    })),
  }))
  const participantesPlanos = participantes.map((participante) => ({ id: participante.id }))
  const final = clasificacionFinal(mangasPlanas, participantesPlanos, capturasPlanas, pequenasPlanas, puntosT)
  res.json({
    mangas: mangas.map((manga, indice) => ({
      id: manga.id,
      nombre: manga.nombre,
      filas: clasificarManga(mangasPlanas[indice], participantesPlanos, capturasPlanas, pequenasPlanas, puntosT).map((fila) => ({
        ...fila,
        nombre: nombres.get(fila.participanteId) ?? null,
      })),
    })),
    final: final.map((fila) => ({ ...fila, nombre: nombres.get(fila.participanteId) ?? null })),
  })
}

async function buscarCampeonato(id: string) {
  const campeonato = await Campeonato.findOne({ id })
  if (!campeonato) throw new HttpError(404, 'Campeonato no encontrado.')
  return campeonato
}

async function idLibre(base: string) {
  let id = base
  let sufijo = 2
  while (await Campeonato.exists({ id })) {
    id = `${base}-${sufijo}`
    sufijo += 1
  }
  return id
}

async function exigirSector(campeonatoId: string, sectorId: string) {
  const sector = await Sector.exists({ id: sectorId, campeonatoId })
  if (!sector) throw new HttpError(400, 'Ese sector no pertenece a este campeonato.')
}

async function exigirParticipanteYManga(campeonatoId: string, participanteId: string, mangaId: string) {
  const [participante, manga] = await Promise.all([
    Participante.exists({ id: participanteId, campeonatoId }),
    Manga.exists({ id: mangaId, campeonatoId }),
  ])
  if (!participante) throw new HttpError(400, 'Ese participante no está inscrito en este campeonato.')
  if (!manga) throw new HttpError(400, 'Esa manga no pertenece a este campeonato.')
}

function longitudCaptura(valor: unknown) {
  const longitud = numeroFinito(valor, 'Indica una longitud en centímetros y la fecha y hora.')
  if (longitud <= 0) throw new HttpError(400, 'Indica una longitud en centímetros y la fecha y hora.')
  return longitud
}

function fechaOpcional(valor: unknown) {
  if (valor === null || valor === '') return null
  return fechaHora(valor)
}

function exigirCierrePosterior(openAt: unknown, closeAt: unknown) {
  if (typeof openAt === 'string' && typeof closeAt === 'string' && openAt >= closeAt) {
    throw new HttpError(400, 'La apertura tiene que ser anterior al cierre.')
  }
}

function asignacionPlana(asignacion: { participanteId: string; tramoId: string; sectorId: string; turno: number }): Asignacion {
  return {
    participanteId: asignacion.participanteId,
    tramoId: asignacion.tramoId,
    sectorId: asignacion.sectorId,
    turno: asignacion.turno === 2 ? 2 : 1,
  }
}

function esClave(error: unknown, campo: string) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000 &&
    'keyPattern' in error &&
    typeof error.keyPattern === 'object' &&
    error.keyPattern !== null &&
    campo in error.keyPattern
  )
}
