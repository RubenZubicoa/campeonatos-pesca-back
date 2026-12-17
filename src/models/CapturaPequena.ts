import { Schema } from 'mongoose'
import { publicar, registrar } from './publicar.js'

const schema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    campeonatoId: { type: String, required: true, index: true },
    participanteId: { type: String, required: true },
    mangaId: { type: String, required: true },
    fechaHora: { type: String, required: true },
  },
  { id: false, timestamps: true, collection: 'capturas-pequenas' },
)

schema.index({ campeonatoId: 1, participanteId: 1, mangaId: 1 })

publicar(schema, ['id', 'participanteId', 'mangaId', 'fechaHora'])

export const CapturaPequena = registrar('CapturaPequena', schema)
