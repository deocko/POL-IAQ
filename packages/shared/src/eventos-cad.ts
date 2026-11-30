import { z } from 'zod';
import { IdentidadSchema } from './identidad';
import { EstadoSchema, UbicacionSchema } from './schemas';
import { ClasificacionCnieSchema } from './cnie';

/**
 * Contrato "API POL-IAQ CAD v1": eventos que viajan entre POL-IAQ y cada CAD.
 * Ver docs/api/asyncapi.yaml para la especificación formal.
 */
const EntradaSchema = z.object({
  preguntaId: z.string(),
  pregunta: z.string(),
  respuesta: z.union([z.string(), z.number(), z.boolean()]),
  respuestaTexto: z.string(),
  textoOriginal: z.string().optional(),
  via: z.enum(['texto', 'voz', 'escenario', 'formulario']),
  en: z.iso.datetime(),
});
/** Respuestas al protocolo de atención, en texto, con la versión del protocolo usada. */
const CuestionarioSchema = z.object({
  protocoloVersion: z.string(),
  protocoloEstado: z.enum(['provisional', 'vigente', 'retirado']),
  entradas: z.array(EntradaSchema),
  /** Transcripción legible (pregunta / respuesta) para el operador y la unidad. */
  transcripcion: z.string(),
});
/** A quién despachar: la primera corporación es la principal, las demás son apoyo. */
const CanalizacionSchema = z.object({
  prioridad: z.enum(['alta', 'media', 'baja']),
  corporaciones: z.array(z.string()).min(1),
  alertas: z.array(z.string()),
});

const Base = z.object({
  /** Identificador único del evento; sirve como idempotency key. */
  eventoId: z.uuid(),
  folio: z.string(),
  /** Número de secuencia por folio, creciente; el receptor descarta duplicados y desordenados. */
  secuencia: z.number().int().nonnegative(),
  ocurridoEn: z.iso.datetime(),
});

// ---- POL-IAQ -> CAD ----
export const IncidenteCreadoSchema = Base.extend({
  tipo: z.literal('incidente.creado'),
  datos: z.object({
    incidenteId: z.string(),
    /** Incidente CNIE de 5 dígitos; `null` si falta afinarlo (ver `cnie`). */
    codigoCnie: z.string().nullable(),
    /** Tipo, subtipo, incidente con nombres y prioridad del CNIE V 3.0. `null` si aún no hay ni subtipo ("Otra emergencia"). */
    cnie: ClasificacionCnieSchema.nullable().optional(),
    prioridad: z.enum(['alta', 'media', 'baja']),
    corporacionSugerida: z.string(),
    ubicacion: UbicacionSchema,
    municipioClave: z.string().nullable(),
    descripcion: z.string().optional(),
    respuestas: z.record(z.string(), z.unknown()),
    asistenciaDirecta: z.boolean(),
    escenario: z.object({ id: z.string(), titulo: z.string() }).optional(),
    cuestionario: CuestionarioSchema,
    canalizacion: CanalizacionSchema,
    /** Con seudónimo el teléfono llega enmascarado; anónimo, sin nombre ni teléfono (se contesta por el chat del folio). */
    reportante: z.object({ nombre: z.string(), telefono: z.string(), confiabilidad: z.number().min(0).max(1), identidad: IdentidadSchema.optional() }),
    evidencias: z.array(z.object({ id: z.string(), tipo: z.string(), url: z.url(), sha256: z.string(), expiraEn: z.iso.datetime() })),
    /**
     * Opcional (compatible con v1). Solo en el reenvío de un folio que ya estaba en curso, p. ej. al
     * migrar un municipio de la consola (Modo B) a su CAD (Modo A): estado, unidad e historial actuales.
     */
    estadoActual: z.object({
      estado: EstadoSchema,
      folioCad: z.string().nullable(),
      unidad: z.object({ unidadId: z.string(), corporacion: z.string(), etiqueta: z.string() }).nullable(),
      historial: z.array(z.object({ estado: EstadoSchema, en: z.iso.datetime(), nota: z.string().optional() })),
    }).optional(),
  }),
});

export const IncidenteActualizadoSchema = Base.extend({
  tipo: z.literal('incidente.actualizado'),
  datos: z.object({
    ubicacion: UbicacionSchema.optional(),
    nuevaEvidencia: z.array(z.object({ id: z.string(), tipo: z.string(), url: z.url(), sha256: z.string(), expiraEn: z.iso.datetime() })).optional(),
    mensajeCiudadano: z.string().optional(),
    cancelado: z.boolean().optional(),
    /** Cuestionario completo tras nuevas respuestas (reemplaza al anterior). */
    cuestionario: CuestionarioSchema.optional(),
    canalizacion: CanalizacionSchema.optional(),
    /** Clasificación CNIE nueva (afinada con respuestas o corregida por un operador). */
    cnie: ClasificacionCnieSchema.nullable().optional(),
  }),
});

// ---- CAD -> POL-IAQ ----
export const IncidenteRecibidoSchema = Base.extend({
  tipo: z.literal('incidente.recibido'),
  datos: z.object({
    folioCad: z.string(),
    operador: z.string().optional(),
    /** Incidente CNIE con el que el CAD registró el folio. Si difiere del de POL-IAQ, cuenta como corrección. */
    codigoCnie: z.string().optional(),
  }),
});
/** El CAD (o el operador en la consola) corrige el código CNIE. Solo incidentes vigentes del CNIE V 3.0. */
export const IncidenteReclasificadoSchema = Base.extend({
  tipo: z.literal('incidente.reclasificado'),
  datos: z.object({
    codigoCnie: z.string(),
    codigoCnieSecundario: z.string().nullable().optional(),
    motivo: z.string().max(500).optional(),
    operador: z.string().optional(),
  }),
});
export const UnidadAsignadaSchema = Base.extend({
  tipo: z.literal('unidad.asignada'),
  datos: z.object({ unidadId: z.string(), corporacion: z.string(), etiqueta: z.string(), etaMinutos: z.number().nonnegative().optional() }),
});
export const UnidadPosicionSchema = Base.extend({
  tipo: z.literal('unidad.posicion'),
  datos: z.object({ unidadId: z.string(), lat: z.number(), lng: z.number(), rumbo: z.number().optional(), etaMinutos: z.number().optional() }),
});
/** Estados que un CAD puede fijar con `incidente.estado` (ver asyncapi.yaml); transferir y cancelar tienen su propio flujo. */
export const EstadoDesdeCadSchema = z.enum(['validado', 'asignado', 'en_camino', 'en_sitio', 'cerrado', 'improcedente']);
export const IncidenteEstadoSchema = Base.extend({
  tipo: z.literal('incidente.estado'),
  datos: z.object({ estado: EstadoDesdeCadSchema, nota: z.string().optional() }),
});
export const IncidenteTransferidoSchema = Base.extend({
  tipo: z.literal('incidente.transferido'),
  datos: z.object({ cadDestinoId: z.string(), corporacionDestino: z.string().optional(), motivo: z.string().optional() }),
});
export const MensajeOperadorSchema = Base.extend({
  tipo: z.literal('mensaje.operador'),
  datos: z.object({ texto: z.string().min(1).max(1000), autor: z.string() }),
});

export const EventoDesdeCadSchema = z.discriminatedUnion('tipo', [
  IncidenteRecibidoSchema,
  IncidenteReclasificadoSchema,
  UnidadAsignadaSchema,
  UnidadPosicionSchema,
  IncidenteEstadoSchema,
  IncidenteTransferidoSchema,
  MensajeOperadorSchema,
]);
export type EventoDesdeCad = z.infer<typeof EventoDesdeCadSchema>;

export const EventoHaciaCadSchema = z.discriminatedUnion('tipo', [IncidenteCreadoSchema, IncidenteActualizadoSchema]);
export type EventoHaciaCad = z.infer<typeof EventoHaciaCadSchema>;
