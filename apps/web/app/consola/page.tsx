'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './consola.css';
import {
  buscarCnie, duracionTexto, estimarRuta, etiquetaCnie, incidenteCnie, nombreLegible, subtipoPermiteAnonimo, type GrupoCnie, type IncidenteCnie, type TiempoEtapa,
  puedeDespachar, etaSuperaMeta,
  CAD_ESTATAL_ID, municipioPorClave, NOMBRE_RESPALDO_ESTATAL, TEXTO_ANONIMA_089, UMBRALES_SEMAFORO_PREDETERMINADOS, esMalUso, tipoCnie, type ColoniaEntrada, type OrdenBandeja,
} from '@pol-iaq/shared/movil';
import { Mapa } from '../../lib/mapa/Mapa';
import { SelectorTema } from '../../lib/tema';
import { Marca } from '../../lib/marca';
import { horaLocal, ZONA_HORARIA } from '../../lib/hora';
import { etiquetaVersion } from '../../lib/version-script';
import * as demo from '../../lib/demo/motor';
import {
  CORPORACION, DEMO, ERRORES, IDENTIDAD, LLEGO, ahoraMs, conectarOperacion, distanciaTexto, ESTADO, ErrorApi, api, esFinal, hace, hora,
  type Accion, type Reporte, type Tablero, type UnidadDisponible, type Yo,
} from './consola';
import { FormUnidad, VistaMunicipios, VistaReportes, VistaSesnsp, tipoDeUnidad } from './municipios';
import { BarraBusqueda, ChipsFiltrosActivos, FILTRO_INICIAL, FiltrosBandeja, cuantosFiltros, PuntoPrioridad, RecatalogarMalUso, ResumenBandeja, Semaforo, UmbralesSemaforoForm, semaforoReporte, usarBandeja, type FiltroVista } from './bandeja';
import { Alta911, textoOrigen } from './alta911';
import { ColoniaDelFolio } from './colonia';

const CLAVE_SESION = 'poliaq.consola.token';

function leerSesion() {
  try { return sessionStorage.getItem(CLAVE_SESION); } catch { return null; }
}
function guardarSesion(t: string | null) {
  try { if (t) sessionStorage.setItem(CLAVE_SESION, t); else sessionStorage.removeItem(CLAVE_SESION); } catch { /* sin almacenamiento */ }
}
/** Evita que una vista vieja (respuesta HTTP lenta) pise una más nueva. */
const esMasViejo = (v: Reporte, actual?: Reporte) => !!actual && actual.actualizadoEn > v.actualizadoEn;
const mensajeDe = (e: unknown) => (e instanceof ErrorApi ? ERRORES[e.codigo] ?? e.mensaje ?? `Error (${e.codigo})` : 'Sin conexión con el API.');

/**
 * Consola del operador/despachador. Para municipios sin CAD integrado (modo
 * consola) y para supervisión, que ve en solo lectura los CAD con sistema propio.
 */
export default function Consola() {
  const [token, setToken] = useState<string | null>(null);
  const [yo, setYo] = useState<Yo | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    const t = leerSesion();
    if (!t) { setListo(true); return; }
    api.yo(t).then((y) => { setToken(t); setYo(y); }).catch(() => guardarSesion(null)).finally(() => setListo(true));
  }, []);

  const salir = useCallback(() => { guardarSesion(null); setToken(null); setYo(null); }, []);

  if (!listo) return <div className="c-centro" aria-busy="true"><div className="esqueleto c-esq-entrar" /><span className="solo-lector">Cargando…</span></div>;
  if (!token || !yo) return <Entrar alEntrar={(t, y) => { guardarSesion(t); setToken(t); setYo(y); }} />;
  return <Mesa token={token} yo={yo} alSalir={salir} />;
}

function Entrar({ alEntrar }: { alEntrar: (token: string, yo: Yo) => void }) {
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    try {
      const { token, ...yo } = await api.sesion(usuario.trim(), clave);
      alEntrar(token, yo);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="c-centro">
      <form className="c-tarjeta c-entrar" onSubmit={enviar}>
        <Marca tam={44} />
        <h1>Consola de operador</h1>
        <p className="suave">Despacho para municipios sin CAD integrado y supervisión.</p>
        <label>Usuario<input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" required /></label>
        <label>Clave<input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="current-password" required /></label>
        {error && <p className="c-error" role="alert">{error}</p>}
        <button className="c-boton c-grande" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        {DEMO && (
          <div className="c-demo c-linea">
            <span>{'Demo con datos de prueba. Usuario: operador. Clave: operador.'}</span>
            <button type="button" className="c-enlace" onClick={() => { setUsuario('operador'); setClave('operador'); }}>Rellenar</button>
            <Link href="/demo/">Crear un reporte</Link>
          </div>
        )}
      </form>
    </div>
  );
}

/** Móvil (<768 px), el mismo punto de corte que consola.css. */
function useEsMovil() {
  const [movil, setMovil] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 767.98px)');
    const act = () => setMovil(q.matches);
    act();
    q.addEventListener('change', act);
    return () => q.removeEventListener('change', act);
  }, []);
  return movil;
}

function Mesa({ token, yo: yoInicial, alSalir }: { token: string; yo: Yo; alSalir: () => void }) {
  const [yo, setYo] = useState(yoInicial);
  const [reportes, setReportes] = useState<Map<string, Reporte>>(new Map());
  const [unidades, setUnidades] = useState<UnidadDisponible[]>([]);
  const [filtro, setFiltro] = useState<FiltroVista>(FILTRO_INICIAL);
  const [orden, setOrden] = useState<OrdenBandeja>('prioridad_demora');
  const [alta, setAlta] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  // Móvil: el panel de filtros edita un borrador; «Aplicar» lo pasa a la bandeja. null = panel cerrado.
  const [borrador, setBorrador] = useState<{ filtro: FiltroVista; orden: OrdenBandeja } | null>(null);
  const esMovil = useEsMovil();
  const botonFiltros = useRef<HTMLButtonElement>(null);
  const mesa = useRef<HTMLDivElement>(null);
  const cabecera = useRef<HTMLElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const [enLinea, setEnLinea] = useState(false);
  const [aviso, setAviso] = useState('');
  const [ahora, setAhora] = useState(() => ahoraMs());
  const [vista, setVista] = useState<'bandeja' | 'unidades' | 'tiempos' | 'reportes' | 'sesnsp' | 'municipios'>('bandeja');
  const supervision = yo.operador.cads.includes('*');
  // Supervisión y CQ CIAS ven varios municipios: solo ellos tienen el filtro de municipio.
  const variosMunicipios = supervision || yo.operador.cads.includes(CAD_ESTATAL_ID);
  // Municipios donde el operador busca colonias (null = todos).
  const municipiosOperador = useMemo(() => (variosMunicipios ? null : yo.cads.filter((c) => c.mio && c.clave).map((c) => c.clave!)), [variosMunicipios, yo.cads]);
  const nombreCad = useCallback((id: string) => yo.cads.find((c) => c.id === id)?.nombre ?? id, [yo.cads]);

  const cargar = useCallback(async () => {
    try {
      // Se cargan también los atendidos: el filtro «Atendidos» y sus contadores los necesitan.
      const [r, u, y] = await Promise.all([api.reportes(token, true), api.unidades(token), api.yo(token)]);
      setYo(y);
      setReportes(new Map(r.reportes.map((x) => [x.folio, x])));
      setUnidades(u.unidades);
      setCargado(true);
      setAviso('');
    } catch (err) {
      if (err instanceof ErrorApi && err.status === 401) alSalir();
      else setAviso(mensajeDe(err));
    }
  }, [token, alSalir]);

  useEffect(() => { void cargar(); }, [cargar]);
  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  useEffect(() => { const t = setInterval(() => setAhora(ahoraMs()), 1000); return () => clearInterval(t); }, []);

  // Tiempo real: cada cambio llega con la vista completa del reporte.
  useEffect(() => conectarOperacion(token, {
    alEnLinea: setEnLinea,
    alRechazo: alSalir,
    alReporte: (v: Reporte) => {
      setReportes((m) => {
        const n = new Map(m);
        const mio = supervision || yo.operador.cads.includes(v.cadId);
        if (!mio) n.delete(v.folio);
        else if (!esMasViejo(v, m.get(v.folio))) n.set(v.folio, v);
        return n;
      });
      void api.unidades(token).then((u) => setUnidades(u.unidades)).catch(() => {});
    },
    alRecargar: () => { void cargarRef.current(); },
  }), [token, supervision, yo.operador.cads, alSalir]);

  const [cargado, setCargado] = useState(false);
  const [creado, setCreado] = useState('');
  useEffect(() => { if (reportes.size || unidades.length) setCargado(true); }, [reportes, unidades]);
  const umbrales = yo.semaforo ?? UMBRALES_SEMAFORO_PREDETERMINADOS;
  // Operador de un municipio: solo sus CAD (el API ya lo filtra); supervisión filtra por municipio sin salir de la bandeja.
  const todosLosReportes = useMemo(() => [...reportes.values()], [reportes]);
  const { lista, contadores, colonias, paraSugerir } = usarBandeja(todosLosReportes, filtro, orden, ahora, umbrales);
  // Los contadores del panel reflejan el borrador, igual que los de la franja reflejan el filtro aplicado.
  const deBorrador = usarBandeja(todosLosReportes, borrador?.filtro ?? filtro, borrador?.orden ?? orden, ahora, umbrales);
  const panelAbierto = esMovil && vista === 'bandeja' && borrador !== null;
  const cerrarPanel = () => { setBorrador(null); botonFiltros.current?.focus(); };
  useEffect(() => { if (!esMovil) setBorrador(null); }, [esMovil]);
  // Con el panel abierto la página de atrás no se desplaza.
  useEffect(() => {
    if (!panelAbierto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [panelAbierto]);
  const actual = sel ? reportes.get(sel) ?? null : null;
  const nuevos = todosLosReportes.filter((r) => r.estado === 'recibido' && r.operable).length;

  async function guardarColonia(e: ColoniaEntrada, motivo: string) {
    if (!actual) return false;
    setAviso('');
    try {
      const v = await api.colonia(token, actual.folio, e, motivo);
      setReportes((m) => (esMasViejo(v, m.get(v.folio)) ? m : new Map(m).set(v.folio, v)));
      return true;
    } catch (err) {
      setAviso(mensajeDe(err));
      if (err instanceof ErrorApi && err.status === 401) alSalir();
      return false;
    }
  }

  async function actuar(a: Accion) {
    if (!actual) return false;
    setAviso('');
    try {
      const v = await api.accion(token, actual.folio, a);
      // La respuesta puede llegar después de un aviso en tiempo real más nuevo.
      setReportes((m) => (esMasViejo(v, m.get(v.folio)) ? m : new Map(m).set(v.folio, v)));
      return true;
    } catch (err) {
      setAviso(mensajeDe(err));
      if (err instanceof ErrorApi && err.status === 401) alSalir();
      return false;
    }
  }

  // Alturas reales de la cabecera y de la barra de la bandeja (cambian al envolverse): con ellas las
  // columnas usan exactamente el alto restante de la ventana y la lista se desplaza dentro de su columna.
  useEffect(() => {
    const m = mesa.current;
    if (!m || typeof ResizeObserver === 'undefined') return;
    const medir = () => {
      m.style.setProperty('--alto-cabecera', `${cabecera.current?.offsetHeight ?? 0}px`);
      m.style.setProperty('--alto-barra', `${barra.current?.offsetHeight ?? 0}px`);
    };
    const o = new ResizeObserver(medir);
    if (cabecera.current) o.observe(cabecera.current);
    if (barra.current) o.observe(barra.current);
    medir();
    return () => o.disconnect();
  }, [vista]);
  // En móvil el detalle se abre como vista completa: se empieza desde arriba.
  const columnas = useRef<HTMLDivElement>(null);
  const abrir = (folio: string | null, conAlta = false) => {
    setSel(folio); setAlta(conAlta);
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(max-width: 767.98px)').matches) { window.scrollTo({ top: 0 }); return; }
    // Tablet y escritorio: las columnas quedan completas a la vista, con la barra de acciones del folio abajo.
    const c = columnas.current;
    if (c) window.scrollTo({ top: Math.max(0, c.getBoundingClientRect().top + window.scrollY - (cabecera.current?.offsetHeight ?? 0) - (barra.current?.offsetHeight ?? 0)) });
  };
  const filtrosActivos = cuantosFiltros(filtro);

  const misCads = yo.cads.filter((c) => c.mio);
  return (
    <div className="c-mesa" ref={mesa}>
      <header className="c-cabecera" ref={cabecera}>
        <div className="c-cabecera-izq">
          <Marca tam={34} />
          <span className="c-cabecera-titulo">Consola<span className="suave c-ocultable">{` · ${yo.operador.nombre}`}</span></span>
        </div>
        <div className="c-cabecera-der">
          <Reloj />
          <span className={`c-conexion ${enLinea ? 'ok' : ''}`} role="status"><span className="c-punto" aria-hidden="true" />{enLinea ? 'En línea' : 'Reconectando…'}</span>
          <SelectorTema />
          <button className="c-boton-sec c-salir" onClick={alSalir}>Salir</button>
        </div>
      </header>
      <div className="c-subcabecera">
        <span>{supervision ? 'Supervisión: todos los CAD' : misCads.map((c) => c.nombre).join(', ')}</span>
        {misCads.some((c) => c.modo === 'webhook') && <span className="c-chip">Los CAD con sistema propio se ven en solo lectura</span>}
      </div>
      {DEMO && <div className="c-demo c-demo-barra c-linea"><span>{'Demo: el API, el CAD y el GPS de las unidades corren simulados en tu navegador. Nada aquí es una emergencia real.'}</span><Link href="/demo/">Abrir la app ciudadana</Link><Velocidad /><span className="suave" data-testid="version">{etiquetaVersion()}</span></div>}
      <nav className="c-pestanas" aria-label="Vistas de la consola">
        {([['bandeja', 'Bandeja'], ['unidades', 'Unidades (GPS)'], ['tiempos', 'Tiempos y quejas'], ['reportes', 'Reportes por municipio'], ...(supervision ? [['sesnsp', 'SESNSP mensual'], ['municipios', 'Municipios']] as const : [])] as const).map(([v, t]) => (
          <button key={v} className={vista === v ? 'activa' : ''} aria-pressed={vista === v} onClick={() => setVista(v)}>{t}</button>
        ))}
      </nav>
      {creado && <div className="c-nota c-creado" role="status" data-testid="aviso-creado"><span>{creado}</span><button className="c-enlace" onClick={() => setCreado('')}>Cerrar</button></div>}
      {aviso && (
        <div className="c-aviso" role="alert">
          <span>{aviso}</span>
          <span className="c-aviso-acciones">
            <button className="c-boton-sec" onClick={() => void cargar()}>Reintentar</button>
            <button className="c-enlace" onClick={() => setAviso('')}>Cerrar</button>
          </span>
        </div>
      )}

      {vista === 'unidades' && <VistaUnidades unidades={unidades} reportes={lista} nombreCad={nombreCad} form={<FormUnidad token={token} yo={yo} unidades={unidades} alGuardar={() => void cargar()} />} />}
      {vista === 'reportes' && <VistaReportes token={token} yo={yo} ahora={ahora} umbrales={umbrales} />}
      {vista === 'sesnsp' && supervision && <VistaSesnsp token={token} />}
      {vista === 'municipios' && supervision && <VistaMunicipios token={token} alCambio={() => void cargar()} />}
      {vista === 'tiempos' && <VistaTiempos token={token} ahora={ahora} nombreCad={nombreCad} alAbrir={(f) => { setSel(f); setAlta(false); setVista('bandeja'); setFiltro({ ...FILTRO_INICIAL, estado: 'todos' }); }} />}
      {vista === 'bandeja' && <div className="c-barra-bandeja" ref={barra}>
        <h2 className="c-linea">{'Bandeja'}{nuevos > 0 && <span className="c-contador">{`${nuevos} ${nuevos === 1 ? 'nuevo' : 'nuevos'}`}</span>}<span className="suave c-pequeno">{`${lista.length} en la lista`}</span></h2>
        <div className="c-barra-acciones">
          <button type="button" ref={botonFiltros} className="c-boton-sec c-boton-filtros" aria-haspopup="dialog" aria-expanded={panelAbierto} onClick={() => setBorrador({ filtro, orden })} data-testid="mostrar-filtros"
            aria-label={filtrosActivos ? `Filtros, ${filtrosActivos} ${filtrosActivos === 1 ? 'activo' : 'activos'}` : 'Filtros'}>
            {'Filtros'}{filtrosActivos > 0 && <span className="c-filtro-n" data-testid="insignia-filtros">{filtrosActivos}</span>}
          </button>
          <button className="c-boton" onClick={() => abrir(null, true)} data-testid="iniciar-reporte">Iniciar nuevo reporte</button>
        </div>
        <BarraBusqueda filtro={filtro} alCambiar={setFiltro} filas={paraSugerir} />
        <ChipsFiltrosActivos filtro={filtro} alCambiar={setFiltro} colonias={colonias} />
      </div>}
      {vista === 'bandeja' && !esMovil && <div id="franja-filtros" className="c-franja-filtros">
        <FiltrosBandeja filtro={filtro} alCambiar={setFiltro} orden={orden} alOrden={setOrden} contadores={contadores} colonias={colonias} variosMunicipios={variosMunicipios} umbrales={umbrales} />
        {supervision && <UmbralesSemaforoForm key={`${umbrales.amarillo}-${umbrales.rojo}`} actuales={umbrales} alGuardar={async (u) => { try { await api.fijarUmbrales(token, u); await cargar(); return null; } catch (e) { return mensajeDe(e); } }} />}
      </div>}
      {panelAbierto && borrador && (
        <div className="c-hoja-fondo" onClick={cerrarPanel}>
          <div className="c-hoja" role="dialog" aria-modal="true" aria-labelledby="titulo-filtros" data-testid="panel-filtros"
            onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') cerrarPanel(); }}>
            <div className="c-hoja-cabeza">
              <h2 id="titulo-filtros">{'Filtros'}</h2>
              <button type="button" className="c-hoja-cerrar" aria-label="Cerrar sin aplicar" onClick={cerrarPanel} autoFocus>×</button>
            </div>
            <div className="c-hoja-cuerpo">
              <FiltrosBandeja filtro={borrador.filtro} alCambiar={(f) => setBorrador({ ...borrador, filtro: f })} orden={borrador.orden} alOrden={(o) => setBorrador({ ...borrador, orden: o })}
                contadores={deBorrador.contadores} colonias={deBorrador.colonias} variosMunicipios={variosMunicipios} umbrales={umbrales} sinQuitar />
              {supervision && <UmbralesSemaforoForm key={`${umbrales.amarillo}-${umbrales.rojo}`} actuales={umbrales} alGuardar={async (u) => { try { await api.fijarUmbrales(token, u); await cargar(); return null; } catch (e) { return mensajeDe(e); } }} />}
            </div>
            <div className="c-hoja-pie">
              <button type="button" className="c-boton-sec" onClick={() => setBorrador({ ...borrador, filtro: FILTRO_INICIAL })} data-testid="limpiar-filtros">Limpiar</button>
              <button type="button" className="c-boton" onClick={() => { setFiltro(borrador.filtro); setOrden(borrador.orden); cerrarPanel(); }} data-testid="aplicar-filtros">
                {`Aplicar (${deBorrador.lista.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
      {vista === 'bandeja' && <div className={`c-columnas ${actual || alta ? 'con-detalle' : ''}`} ref={columnas}>
        <section className="c-bandeja" aria-label="Bandeja de reportes">
          {!cargado && !aviso && <div aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="esqueleto c-esq-item" />)}<span className="solo-lector">Cargando reportes…</span></div>}
          {cargado && !lista.length && (
            <div className="estado c-tarjeta">
              <span className="estado-icono" aria-hidden="true">✓</span>
              <h3>{todosLosReportes.length ? 'Ningún reporte con estos filtros' : 'Sin reportes por ahora'}</h3>
              <p>{todosLosReportes.length ? 'Quita o cambia un filtro.' : 'Los nuevos aparecen aquí al instante.'}</p>
            </div>
          )}
          <div className="c-lista-bandeja">
          {lista.map((r) => (
            <button key={r.folio} className={`c-item p-${r.prioridad} ${sel === r.folio ? 'sel' : ''} ${esFinal(r.estado) ? 'final' : ''}`} onClick={() => abrir(r.folio)} data-folio={r.folio}>
              <div className="c-fila">
                <span className="c-linea c-item-titulo"><PuntoPrioridad p={r.prioridad} cnie={r.cnie?.prioridad} /><strong>{r.incidente}</strong></span>
                <Semaforo s={semaforoReporte(r, ahora, umbrales)} />
              </div>
              {/* Una línea de estado: el estado y solo lo que pide atención (911, mal uso, asistencia directa, queja). */}
              <div className="c-etiquetas">
                <span className={`c-chip e-${r.estado}`}>{ESTADO[r.estado]}</span>
                {r.origen === '911' && <span className="c-chip c-chip-911" data-testid="origen-911">{textoOrigen(r)}</span>}
                {esMalUso(r.cnie?.tipo.codigo) && <span className="c-chip c-chip-alerta">Mal uso</span>}
                {r.asistenciaDirecta && <span className="c-chip c-chip-alerta">Asistencia directa</span>}
                {r.opinion?.queja && <span className="c-chip c-chip-alerta">Queja</span>}
                {r.cnie ? <span className="c-item-cnie" title="Código y prioridad oficial del CNIE V 3.0">{`CNIE ${r.cnie.incidente?.codigo ?? r.cnie.subtipo.codigo}${r.cnie.prioridad ? ` · oficial ${r.cnie.prioridad}` : ''}`}</span> : <span className="c-chip c-chip-aviso">Sin código CNIE</span>}
              </div>
              <div className="suave c-pequeno">{`${r.folio} · ${nombreCad(r.cadId)}${r.municipioClave ? ` · ${municipioPorClave(r.municipioClave)?.nombre ?? r.municipioClave}` : ''} · hace ${hace(r.creadoEn, ahora)}${r.operable ? '' : ' · solo lectura'}${r.automatico ? ' · demo automática' : ''}`}</div>
              {r.ruta?.canal === '089' ? <div className="c-pequeno c-respaldo">{TEXTO_ANONIMA_089}</div> : r.respaldo && <div className="c-pequeno c-respaldo">{r.respaldo}</div>}
              {r.escalaAlC5En && <Cuenta hasta={r.escalaAlC5En} ahora={ahora} />}
            </button>
          ))}
          </div>
        </section>

        {alta ? (
          <Alta911 token={token} municipios={municipiosOperador} alCancelar={() => setAlta(false)} alCrear={(r, nuevo) => {
            setReportes((m) => new Map(m).set(r.folio, r));
            setAlta(false); setSel(r.folio); setFiltro(FILTRO_INICIAL);
            setAviso('');
            setCreado(`Folio ${r.folio} creado por llamada al 911${nuevo ? '; el reportante quedó dado de alta' : ''}.`);
          }} />
        ) : actual ? (
          <Detalle key={actual.folio} r={actual} ahora={ahora} unidades={unidades} yo={yo} nombreCad={nombreCad} actuar={actuar} alCerrar={() => setSel(null)}
            municipios={municipiosOperador} alGuardarColonia={guardarColonia} />
        ) : (
          <ResumenBandeja reportes={todosLosReportes} contadores={contadores} ahora={ahora} umbrales={umbrales}
            alFiltrar={(f) => setFiltro(f)} alAbrir={(f) => abrir(f)} />
        )}
      </div>}
    </div>
  );
}

function Cuenta({ hasta, ahora }: { hasta: string; ahora: number }) {
  const s = Math.round((new Date(hasta).getTime() - ahora) / 1000);
  return <div className="c-cuenta">{s > 0 ? `Sin acuse: se escala al ${NOMBRE_RESPALDO_ESTATAL} en ${s} s` : `Escalando al ${NOMBRE_RESPALDO_ESTATAL}…`}</div>;
}

/** Secciones del detalle del folio, en orden. */
const SECCIONES = [
  ['resumen', 'Resumen'], ['ubicacion', 'Ubicación'], ['tiempos', 'Tiempos'], ['unidad', 'Unidad'],
  ['evidencia', 'Evidencia'], ['mensajes', 'Mensajes'], ['historial', 'Historial'],
] as const;
type Panel = 'asignar' | 'transferir' | 'cerrar' | 'recatalogar';

/**
 * Detalle del folio. Siete secciones fijas (Resumen, Ubicación, Tiempos, Unidad, Evidencia, Mensajes,
 * Historial) con un índice arriba, y una barra de acciones fija abajo: el siguiente paso como acción
 * principal y, agrupadas, Asignar, Transferir, Cerrar y Recatalogar (cada una abre su panel).
 */
function Detalle({
  r, ahora, unidades, yo, nombreCad, actuar, alCerrar, municipios, alGuardarColonia,
}: {
  r: Reporte; ahora: number; unidades: UnidadDisponible[]; yo: Yo; nombreCad: (id: string) => string;
  actuar: (a: Accion) => Promise<boolean>; alCerrar: () => void;
  municipios: readonly string[] | null; alGuardarColonia: (e: ColoniaEntrada, motivo: string) => Promise<boolean>;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [unidadId, setUnidadId] = useState('');
  const [texto, setTexto] = useState('');
  const [destino, setDestino] = useState('');
  const [motivo, setMotivo] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const raiz = useRef<HTMLElement>(null);

  // El CQ CIAS puede mandar unidades de cualquier CAD (coordina a todo el estado).
  const delCad = unidades.filter((u) => puedeDespachar(r.cadId, u.cadId));
  const principal = r.canalizacion.corporaciones[0];
  // Llegada estimada por calles desde el GPS de cada unidad (el API usa ruta real si tiene servicio de rutas).
  const conRuta = delCad.map((u) => ({ u, ruta: u.posicion ? estimarRuta(u.posicion, r.ubicacion) : null }));
  // Primero las libres de la corporación principal, cada grupo de la más cercana a la más lejana.
  const opciones = conRuta.sort((a, b) =>
    Number(!!a.u.ocupadaEn) - Number(!!b.u.ocupadaEn)
    || Number(b.u.corporacion === principal) - Number(a.u.corporacion === principal)
    || (a.ruta?.segundos ?? Infinity) - (b.ruta?.segundos ?? Infinity));
  const sugerida = opciones.find((o) => !o.u.ocupadaEn && o.ruta);

  async function hacer(a: Accion, despues?: () => void) {
    setOcupado(true);
    if (await actuar(a)) { despues?.(); setPanel(null); }
    setOcupado(false);
  }

  const puede = (e: Reporte['estado']) => r.transiciones.includes(e);
  const recibir = r.estado === 'recibido' || r.estado === 'transferido';
  // Se puede (re)asignar mientras la unidad no ha salido.
  const puedeAsignar = !recibir && (puede('asignado') || r.estado === 'asignado');
  const puedeCerrar = puede('cerrado') || puede('improcedente');
  const final = esFinal(r.estado);
  const opera = r.operable;
  const mapa = `https://www.openstreetmap.org/?mlat=${r.ubicacion.lat}&mlon=${r.ubicacion.lng}#map=18/${r.ubicacion.lat}/${r.ubicacion.lng}`;
  const unidadMapa = r.unidad?.lat != null && r.unidad.lng != null
    ? { id: r.unidad.unidadId, etiqueta: r.unidad.etiqueta, lat: r.unidad.lat, lng: r.unidad.lng, rumbo: r.unidad.rumbo }
    : null;
  const otras = final ? [] : delCad.filter((u) => u.posicion && u.unidadId !== r.unidad?.unidadId).map((u) => ({ id: u.unidadId, etiqueta: u.etiqueta, lat: u.posicion!.lat, lng: u.posicion!.lng, ocupada: !!u.ocupadaEn }));

  // Siguiente paso del folio: la única acción principal de la vista.
  const siguiente: { texto: string; accion: Accion } | null = !opera || final ? null
    : recibir ? { texto: 'Recibir reporte', accion: { accion: 'recibir' } }
    : puedeAsignar && !r.unidad && sugerida ? { texto: `Asignar ${sugerida.u.etiqueta}`, accion: { accion: 'asignar_cercana' } }
    : puede('en_camino') && r.unidad ? { texto: 'Unidad en camino', accion: { accion: 'estado', estado: 'en_camino' } }
    : puede('en_sitio') ? { texto: 'Unidad en sitio', accion: { accion: 'estado', estado: 'en_sitio' } }
    : puede('cerrado') ? { texto: 'Cerrar como atendido', accion: { accion: 'estado', estado: 'cerrado', nota: 'Atendido por el operador' } }
    : null;
  const ir = (id: string) => raiz.current?.querySelector(`#sec-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const alternar = (p: Panel) => setPanel((x) => (x === p ? null : p));
  const etaFuera = r.unidad?.etaMinutos != null && !final && r.estado !== 'en_sitio'
    && etaSuperaMeta(Math.ceil((r.tiempos.llegada.segundos ?? 0) / 60) + r.unidad.etaMinutos, r.tiempos.llegada.metaSegundos);

  return (
    <section className="c-detalle c-folio" aria-label={`Reporte ${r.folio}`} ref={raiz} onKeyDown={(e) => { if (e.key === 'Escape') setPanel(null); }}>
      <div className="c-folio-arriba">
        <div className="c-fila">
          <button className="c-boton-sec c-volver" onClick={alCerrar} data-testid="atras">← Atrás</button>
          <span className="suave c-pequeno">{`Actualizado ${hora(r.actualizadoEn)}`}</span>
        </div>
        <nav className="c-secciones" aria-label="Secciones del folio">
          {SECCIONES.map(([id, t]) => <button key={id} type="button" onClick={() => ir(id)}>{t}</button>)}
        </nav>
      </div>

      {/* ── Resumen ── */}
      <section id="sec-resumen" className="c-seccion" aria-labelledby="t-resumen">
        <h3 id="t-resumen" className="solo-lector">Resumen</h3>
        <div className={`c-tarjeta c-titulo p-${r.prioridad}`}>
          <div className="c-fila">
            <div className="c-linea"><PuntoPrioridad p={r.prioridad} cnie={r.cnie?.prioridad} /><h2>{r.incidente}</h2></div>
            <span className={`c-chip e-${r.estado}`}>{ESTADO[r.estado]}</span>
          </div>
          <div className="c-folio-id">{`${r.folio}${r.folioCad && r.folioCad !== r.folio ? ` · CAD ${r.folioCad}` : ''}`}</div>
          <div className="suave c-linea c-pequeno">
            <span>{`${nombreCad(r.cadId)} · hace ${hace(r.creadoEn, ahora)}`}</span>
            <span data-testid="municipio-clave" title="Clave INEGI del municipio donde ocurre">{r.municipioClave ? `· Municipio ${r.municipioClave} · ${municipioPorClave(r.municipioClave)?.nombre ?? ''}` : '· Fuera de Querétaro'}</span>
            <span data-testid="origen-detalle">{`· Origen: ${textoOrigen(r)}`}</span>
          </div>
          {(r.asistenciaDirecta || r.escenarioId || r.ruta?.canal === '089' || r.automatico || r.canalizacion.alertas.length > 0) && (
            <div className="c-etiquetas">
              {r.asistenciaDirecta && <span className="c-chip c-chip-alerta">Botón de asistencia directa</span>}
              {r.ruta?.canal === '089' && <span className="c-chip c-chip-aviso" data-testid="canal">{TEXTO_ANONIMA_089}</span>}
              {r.canalizacion.alertas.map((a) => <span key={a} className="c-chip c-chip-alerta">{a}</span>)}
              {r.escenarioId && <span className="c-chip">Acceso rápido de lugar guardado</span>}
              {r.automatico && <span className="c-chip c-chip-neutro">Demo automática</span>}
            </div>
          )}
          {r.respaldo && <p className="c-respaldo" data-testid="respaldo">{r.respaldo}</p>}
          {r.ruta && r.ruta.cadOrigen !== r.cadId && <p className="suave c-pequeno" data-testid="cad-origen">{`Se creó para ${nombreCad(r.ruta.cadOrigen)}; hoy lo atiende ${nombreCad(r.cadId)}.`}</p>}
          {r.cerradoPorDemo && <p className="c-nota c-pequeno">Lo cerró la demo automática para acelerar el recorrido. En el servicio real, el reporte lo cierra el operador con “Cerrar como atendido”.</p>}
          {r.escalaAlC5En && <Cuenta hasta={r.escalaAlC5En} ahora={ahora} />}
        </div>

        <div className="c-tarjeta c-datos">
          <ClasificacionCnie r={r} alCorregir={opera ? () => setPanel('recatalogar') : undefined} />
          <div className="c-datos-rejilla">
            <div>
              <h4>Reportante</h4>
              {r.reportante ? (
                <>
                  <div className="c-linea"><span>{r.reportante.identidad === 'anonimo' ? TEXTO_ANONIMA_089 : r.reportante.nombre}</span>{r.reportante.identidad && r.reportante.identidad !== 'completa' && <span className="c-chip">{IDENTIDAD[r.reportante.identidad]}</span>}</div>
                  {r.reportante.identidad === 'completa' || !r.reportante.identidad
                    ? <a href={`tel:${r.reportante.telefono}`}>{r.reportante.telefono}</a>
                    : <div className="suave c-pequeno" data-testid="telefono-oculto">{`${r.reportante.telefono ? `Teléfono oculto, termina en ${r.reportante.telefono.slice(-4)}` : 'Sin teléfono'}. Contesta por el chat del folio.`}</div>}
                  <div className="suave c-pequeno">{`Confiabilidad ${Math.round(r.reportante.confiabilidad * 100)}%`}</div>
                </>
              ) : <div className="suave">No disponible</div>}
            </div>
            <div>
              <h4>Canalización sugerida</h4>
              <ol className="c-lista">{r.canalizacion.corporaciones.map((c, i) => <li key={c}>{`${CORPORACION[c] ?? c} ${i === 0 ? '(principal)' : '(apoyo)'}`}</li>)}</ol>
            </div>
          </div>
        </div>

        <details className="c-tarjeta c-plegable" open={r.cuestionario.pendientes.length > 0 || !!r.descripcion}>
          <summary>{`Cuestionario de la despachadora virtual${r.cuestionario.pendientes.length ? ` · faltan ${r.cuestionario.pendientes.length}` : ''}`}</summary>
          {r.descripcion && <p><strong>Relato:</strong> {r.descripcion}</p>}
          <pre className="c-transcripcion">{sinCabecera(r.cuestionario.transcripcion) || 'Sin respuestas todavía.'}</pre>
          {r.cuestionario.pendientes.length > 0 && (
            <>
              <h4>Faltan por preguntar</h4>
              <ul className="c-lista">{r.cuestionario.pendientes.map((p) => <li key={p}>{p}</li>)}</ul>
            </>
          )}
          {r.recomendaciones.length > 0 && (
            <>
              <h4>Indicaciones que recibió el ciudadano</h4>
              <ul className="c-lista">{r.recomendaciones.map((p) => <li key={p}>{p}</li>)}</ul>
            </>
          )}
        </details>

        {r.opinion && (
          <div className={`c-tarjeta ${r.opinion.queja ? 'c-queja' : ''}`}>
            <h4>{r.opinion.queja ? 'Queja del ciudadano' : 'Calificación del ciudadano'}</h4>
            <div className="c-linea"><span aria-label={`${r.opinion.calificacion} de 5`}>{'★'.repeat(r.opinion.calificacion) + '☆'.repeat(5 - r.opinion.calificacion)}</span><span>{`· ${LLEGO[r.opinion.llegoUnidad]}`}</span></div>
            {r.opinion.comentario && <p className="c-cita">“{r.opinion.comentario}”</p>}
            <div className="suave c-pequeno">{hora(r.opinion.en)}</div>
          </div>
        )}
      </section>

      {/* ── Ubicación ── */}
      <section id="sec-ubicacion" className="c-seccion" aria-labelledby="t-ubicacion">
        <h3 id="t-ubicacion" className="c-seccion-titulo">Ubicación</h3>
        <div className="c-tarjeta">
          {r.ubicacion.referencia && <div>{r.ubicacion.referencia}</div>}
          <ColoniaDelFolio r={r} municipios={municipios} ocupado={ocupado} alGuardar={async (e, m) => { setOcupado(true); try { return await alGuardarColonia(e, m); } finally { setOcupado(false); } }} />
          <div className="c-linea c-pequeno">
            <span className="suave">{`${r.ubicacion.lat.toFixed(5)}, ${r.ubicacion.lng.toFixed(5)}${r.ubicacion.precisionMetros ? ` · ±${Math.round(r.ubicacion.precisionMetros)} m` : ''}`}</span>
            <a href={mapa} target="_blank" rel="noreferrer">Abrir en OpenStreetMap</a>
          </div>
          <Mapa reporte={r.ubicacion} unidad={unidadMapa} unidades={otras} alto={240} titulo={`Mapa del reporte ${r.folio}${r.unidad ? ` con ${r.unidad.etiqueta}` : ''}`} />
          {!final && <p className="suave c-pequeno c-leyenda c-linea"><span><span className="c-punto-l asignada" />{'asignada'}</span><span><span className="c-punto-l libre" />{'libre'}</span><span><span className="c-punto-l ocupada" />{'ocupada'}</span></p>}
        </div>
      </section>

      {/* ── Tiempos ── */}
      <section id="sec-tiempos" className="c-seccion" aria-labelledby="t-tiempos">
        <h3 id="t-tiempos" className="c-seccion-titulo">Tiempos</h3>
        <div className="c-tarjeta"><Tiempos t={r.tiempos} /></div>
      </section>

      {/* ── Unidad ── */}
      <section id="sec-unidad" className="c-seccion" aria-labelledby="t-unidad">
        <h3 id="t-unidad" className="c-seccion-titulo">Unidad</h3>
        <div className="c-tarjeta">
          {r.unidad ? (
            <div className="c-linea">
              <strong>{r.unidad.etiqueta}</strong>
              <span className="suave">{`${CORPORACION[r.unidad.corporacion] ?? r.unidad.corporacion}${r.unidad.distanciaMetros != null && r.unidad.distanciaMetros > 0 ? ` · a ${distanciaTexto(r.unidad.distanciaMetros)}` : ''}${r.unidad.etaMinutos ? ` · llega en ~${r.unidad.etaMinutos} min` : r.estado === 'en_sitio' ? ' · en el lugar' : ''}`}</span>
            </div>
          ) : <p className="suave">{recibir ? 'Recibe el reporte: el sistema asigna solo la unidad libre más cercana por ruta.' : final ? 'Sin unidad.' : 'Sin unidad asignada todavía.'}</p>}
          {etaFuera && (
            <p className="c-aviso-meta" role="alert" data-testid="eta-meta">{`La llegada estimada (~${r.unidad!.etaMinutos} min más) supera la meta de llegada (${Math.round(r.tiempos.llegada.metaSegundos / 60)} min). Busca una unidad más cercana o pide apoyo a otra corporación.`}</p>
          )}
          {opera && !final && !recibir && (puede('en_camino') || puede('en_sitio')) && (
            <div className="c-botones">
              {puede('en_camino') && <button className="c-boton-sec" disabled={ocupado} onClick={() => hacer({ accion: 'estado', estado: 'en_camino' })}>En camino</button>}
              {puede('en_sitio') && <button className="c-boton-sec" disabled={ocupado} onClick={() => hacer({ accion: 'estado', estado: 'en_sitio' })}>Unidad en sitio</button>}
            </div>
          )}
          {r.automatico && opera && !final && <p className="c-nota c-pequeno">La demo automática está llevando este reporte. Si haces cualquier acción, tomas el control y la demo deja de avanzarlo sola.</p>}
        </div>
      </section>

      {/* ── Evidencia ── */}
      <section id="sec-evidencia" className="c-seccion" aria-labelledby="t-evidencia">
        <h3 id="t-evidencia" className="c-seccion-titulo">{`Evidencia${r.evidencias.length ? ` (${r.evidencias.length})` : ''}`}</h3>
        <div className="c-tarjeta">
          {!r.evidencias.length && <p className="suave">Sin fotos, videos ni audios.</p>}
          {r.evidencias.length > 0 && (
            <ul className="c-evidencias">
              {r.evidencias.map((e) => (
                <li key={e.id}>
                  {e.url.startsWith('data:image/') ? <a href={e.url} target="_blank" rel="noreferrer"><img src={e.url} alt={`Foto del reporte ${r.folio}`} /></a> : <a href={e.url} target="_blank" rel="noreferrer">{e.tipo}</a>}
                  <span className="c-pequeno c-linea"><span className="suave">Huella SHA-256</span><code className="c-hash" data-testid="hash-consola">{e.sha256}</code>{e.expiraEn ? <span className="suave">{`· enlace vence ${hora(e.expiraEn)}`}</span> : null}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* ── Mensajes ── */}
      <section id="sec-mensajes" className="c-seccion" aria-labelledby="t-mensajes">
        <h3 id="t-mensajes" className="c-seccion-titulo">Mensajes</h3>
        <div className="c-tarjeta">
          <div className="c-chat">
            {!r.mensajes.length && <div className="suave">Sin mensajes.</div>}
            {r.mensajes.map((m) => (
              <div key={m.id} className={`c-msj ${m.autor}`}>
                <div className="c-pequeno suave">{`${m.autor === 'ciudadano' ? 'Ciudadano' : m.nombreAutor ?? 'Operador'} · ${hora(m.en)}`}</div>
                {m.texto}
              </div>
            ))}
          </div>
          {opera && !final && (
            <form className="c-form" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) void hacer({ accion: 'mensaje', texto: texto.trim() }, () => setTexto('')); }}>
              <input placeholder="Escribe al ciudadano…" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} aria-label="Mensaje al ciudadano" />
              <button className="c-boton-sec" disabled={ocupado || !texto.trim()}>Enviar</button>
            </form>
          )}
        </div>
      </section>

      {/* ── Historial ── */}
      <section id="sec-historial" className="c-seccion" aria-labelledby="t-historial">
        <h3 id="t-historial" className="c-seccion-titulo">Historial</h3>
        <div className="c-tarjeta">
          <ul className="c-lista">{r.historial.map((h, i) => <li key={i}>{`${hora(h.en)} · ${ESTADO[h.estado]}${h.nota ? ` (${h.nota})` : ''}`}</li>)}</ul>
          {r.correccionesCnie.length > 0 && (
            <>
              <h4>Correcciones del código CNIE (bitácora)</h4>
              <ul className="c-lista c-pequeno" data-testid="cnie-correcciones">
                {r.correccionesCnie.map((x) => (
                  <li key={x.en + x.a}>{`${hora(x.en)} · ${x.de ?? 'sin código'} → ${x.a}${incidenteCnie(x.a) ? ` (${nombreLegible(incidenteCnie(x.a)!.nombre)})` : ''}${x.tipoA && x.tipoDe !== x.tipoA ? ` · tipo ${x.tipoDe ?? '—'} → ${x.tipoA} ${tipoCnie(x.tipoA)?.nombre ?? ''}` : ''} · ${x.actor.replace(/^operador:/, '')}${x.motivo ? ` · “${x.motivo}”` : ''}`}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      {!opera && !final && <p className="c-nota">Este CAD despacha en su propio sistema. Aquí ves el reporte en tiempo real, pero las acciones se hacen en el CAD.</p>}

      {/* ── Barra de acciones fija ── */}
      {opera && (
        <div className="c-barra-acciones-folio" data-testid="barra-acciones">
          {panel && (
            <div className="c-panel-accion" role="region" aria-label={`Acción: ${panel}`} data-testid={`panel-${panel}`}>
              <div className="c-fila">
                <h4>{{ asignar: r.unidad ? 'Reasignar unidad' : 'Asignar unidad', transferir: 'Transferir a otro CAD', cerrar: 'Cerrar el reporte', recatalogar: 'Recatalogar' }[panel]}</h4>
                <button type="button" className="c-hoja-cerrar" aria-label="Cerrar panel" onClick={() => setPanel(null)}>×</button>
              </div>
              {panel === 'asignar' && (
                <>
                  {sugerida && sugerida.u.unidadId !== r.unidad?.unidadId && (
                    <button className="c-boton c-ancho" disabled={ocupado} onClick={() => hacer({ accion: 'asignar_cercana' })}>
                      {`Asignar la más cercana: ${sugerida.u.etiqueta} · ${distanciaTexto(sugerida.ruta!.metros)} · ~${Math.max(1, Math.ceil(sugerida.ruta!.segundos / 60))} min`}
                    </button>
                  )}
                  {r.unidad && <p className="suave c-pequeno">La unidad se asignó sola por cercanía. Cámbiala solo si hace falta (por ejemplo, si la asignada no puede ir).</p>}
                  <div className="c-form">
                    <select value={unidadId} onChange={(e) => setUnidadId(e.target.value)} aria-label={r.unidad ? 'Reasignar a otra unidad' : 'Elegir otra unidad'}>
                      <option value="">Elige una unidad…</option>
                      {opciones.map(({ u, ruta }) => (
                        <option key={u.unidadId} value={u.unidadId} disabled={!!u.ocupadaEn}>
                          {`${u.etiqueta} · ${CORPORACION[u.corporacion] ?? u.corporacion}${ruta ? ` · ${distanciaTexto(ruta.metros)} · ~${Math.max(1, Math.ceil(ruta.segundos / 60))} min` : ' · sin GPS'}${u.ocupadaEn ? ` (ocupada en ${u.ocupadaEn})` : ''}`}
                        </option>
                      ))}
                    </select>
                    <button className="c-boton-sec" disabled={ocupado || !unidadId} onClick={() => hacer({ accion: 'asignar', unidadId }, () => setUnidadId(''))}>{r.unidad ? 'Reasignar' : 'Asignar'}</button>
                  </div>
                  <p className="suave c-pequeno">El tiempo de llegada se calcula por ruta desde el GPS de la unidad; no se escribe a mano.</p>
                </>
              )}
              {panel === 'transferir' && (
                <div className="c-form">
                  <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="CAD destino">
                    <option value="">Transferir a…</option>
                    {yo.cads.filter((c) => c.id !== r.cadId && c.conectado).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                  <input placeholder="Motivo (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} aria-label="Motivo de la transferencia" />
                  <button className="c-boton" disabled={ocupado || !destino} onClick={() => hacer({ accion: 'transferir', cadDestinoId: destino, ...(motivo && { motivo }) })}>Transferir</button>
                </div>
              )}
              {panel === 'cerrar' && (
                <div className="c-botones">
                  {puede('cerrado') && <button className="c-boton" disabled={ocupado} onClick={() => hacer({ accion: 'estado', estado: 'cerrado', nota: 'Atendido por el operador' })}>Cerrar como atendido</button>}
                  {puede('improcedente') && <button className="c-boton-sec c-peligro" disabled={ocupado} onClick={() => hacer({ accion: 'estado', estado: 'improcedente' })}>Improcedente</button>}
                  {!puedeCerrar && <p className="suave c-pequeno">Se cierra como atendido cuando la unidad está en sitio.</p>}
                </div>
              )}
              {panel === 'recatalogar' && (
                <>
                  <CorregirCnie r={r} ocupado={ocupado} hacer={hacer} />
                  <RecatalogarMalUso r={r} ocupado={ocupado} hacer={hacer} />
                </>
              )}
            </div>
          )}
          <div className="c-acciones-folio">
            {siguiente && <button className="c-boton c-accion-principal" disabled={ocupado} onClick={() => void hacer(siguiente.accion)} data-testid="accion-principal">{siguiente.texto}</button>}
            <div className="c-acciones-sec" role="group" aria-label="Más acciones">
              {!final && <button className={`c-boton-sec ${panel === 'asignar' ? 'activa' : ''}`} aria-expanded={panel === 'asignar'} disabled={!puedeAsignar} title={puedeAsignar ? undefined : recibir ? 'Primero recibe el reporte' : 'La unidad ya salió'} onClick={() => alternar('asignar')}>Asignar</button>}
              {!final && <button className={`c-boton-sec ${panel === 'transferir' ? 'activa' : ''}`} aria-expanded={panel === 'transferir'} disabled={!puede('transferido')} onClick={() => alternar('transferir')}>Transferir</button>}
              {!final && <button className={`c-boton-sec ${panel === 'cerrar' ? 'activa' : ''}`} aria-expanded={panel === 'cerrar'} disabled={!puedeCerrar} title={puedeCerrar ? undefined : 'Se cierra cuando la unidad está en sitio'} onClick={() => alternar('cerrar')}>Cerrar</button>}
              <button className={`c-boton-sec ${panel === 'recatalogar' ? 'activa' : ''}`} aria-expanded={panel === 'recatalogar'} onClick={() => alternar('recatalogar')}>Recatalogar</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** La versión del protocolo queda en el folio; al operador solo se le muestran las respuestas. */
const sinCabecera = (t: string) => (t.startsWith('Cuestionario protocolo') ? t.split('\n').slice(1).join('\n') : t);

const ESTADO_ETAPA: Record<TiempoEtapa['estado'], string> = {
  cumplida: 'En meta', excedida: 'Fuera de meta', en_curso: 'En curso', en_riesgo: 'Por vencer', pendiente: 'Pendiente', omitida: '—',
};

const ORIGEN_CNIE: Record<string, string> = {
  catalogo: 'Código de la opción que eligió el ciudadano',
  respuestas: 'Afinado con lo que contestó el ciudadano',
  ciudadano: 'Elegido por el ciudadano en el catálogo completo',
  operador: 'Corregido por un operador',
};

/**
 * Clasificación CNIE V 3.0 del folio (solo lectura): etiqueta completa y las dos prioridades
 * (CNIE y operativa). La corrección se hace con «Recatalogar» en la barra de acciones.
 */
function ClasificacionCnie({ r, alCorregir }: { r: Reporte; alCorregir?: () => void }) {
  const c = r.cnie;
  const difiere = c?.prioridad && c.prioridad.toLowerCase() !== r.prioridad;
  // Un reporte anónimo que se reclasifica a un subtipo que no admite anónimo: no se puede devolver la llamada.
  const anonimoFuera = r.reportante?.identidad === 'anonimo' && c && !subtipoPermiteAnonimo(c.subtipo.codigo) && c.origen === 'operador';
  return (
    <div className="c-cnie" data-testid="cnie">
      <div className="c-fila">
        <h4>Clasificación CNIE</h4>
        <span className="suave c-pequeno">{`V ${c?.version ?? '3.0'}`}</span>
      </div>
      {c ? (
        <>
          <p className="c-cnie-etiqueta" data-testid="cnie-etiqueta">{r.cnieEtiqueta}</p>
          <div className="c-linea c-pequeno">
            {c.prioridad && <span className={c.prioridad === 'ALTA' ? 'c-texto-alerta' : ''} data-testid="prioridad-cnie">{`Prioridad CNIE (oficial): ${c.prioridad}`}</span>}
            <span data-testid="prioridad-operativa">{`${c.prioridad ? '· ' : ''}Prioridad operativa (respuesta): ${r.prioridad}`}</span>
            {c.secundario && <span title={nombreLegible(c.secundario.nombre)}>{`· Secundario ${c.secundario.codigo} · ${nombreLegible(c.secundario.nombre)}`}</span>}
          </div>
          {difiere && <p className="suave c-pequeno" data-testid="prioridades-nota">{'No es un error que difieran: la prioridad CNIE es la oficial del catálogo nacional para este tipo de incidente; la operativa es la que usa POL-IAQ para despachar según lo que contestó el ciudadano (armas, heridos, si sigue ocurriendo). Las dos se guardan.'}</p>}
          <p className="suave c-pequeno">{`${ORIGEN_CNIE[c.origen]}${!c.incidente ? '. Falta el incidente.' : '.'}`}</p>
        </>
      ) : (
        <p className="c-nota c-pequeno">Sin código CNIE. El ciudadano eligió “Otra emergencia”: asígnale el incidente que corresponda.</p>
      )}
      {anonimoFuera && <p className="c-nota c-pequeno">El reporte llegó como anónimo y este subtipo normalmente no lo admite. Contesta por el chat del folio.</p>}
      {alCorregir && !c?.incidente && <button type="button" className="c-boton-sec" onClick={alCorregir}>Asignar código</button>}
    </div>
  );
}

/** Corrección del código CNIE (queda en la bitácora). Va en el panel «Recatalogar». */
function CorregirCnie({ r, ocupado, hacer }: { r: Reporte; ocupado: boolean; hacer: (a: Accion, despues?: () => void) => Promise<void> }) {
  const [busqueda, setBusqueda] = useState('');
  const [elegido, setElegido] = useState<IncidenteCnie | null>(null);
  const [motivo, setMotivo] = useState('');
  // Mal Uso (tipo 7) tiene su propia acción, con motivo obligatorio.
  const resultados = useMemo(() => buscarCnie(busqueda, 8).filter((i) => !esMalUso(i.codigo)), [busqueda]);
  const c = r.cnie;
  const vistaPrevia = elegido ? etiquetaCnie({ tipo: elegido.tipo, subtipo: elegido.subtipo, incidente: elegido, prioridad: elegido.prioridad }) : '';
  return (
    <div className="c-corregir-cnie">
      <label className="c-campo">{c?.incidente ? 'Corregir el código CNIE: busca por nombre o código' : 'Asignar el código CNIE: busca por nombre o código'}
        <input type="search" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setElegido(null); }} placeholder="Ej. robo negocio, riña, 30202" data-testid="cnie-buscar" autoComplete="off" />
      </label>
      {busqueda.trim() && !elegido && (
        resultados.length ? (
          <ul className="c-cnie-resultados" role="listbox" aria-label="Incidentes del CNIE">
            {resultados.map((i) => (
              <li key={i.codigo}>
                <button type="button" role="option" aria-selected={false} onClick={() => setElegido(i)}>
                  <span className="c-linea"><strong>{i.codigo}</strong><span>{nombreLegible(i.nombre)}</span></span>
                  <span className="suave c-pequeno">{`${i.tipo.nombre} / ${i.subtipo.nombreCorto} · ${i.prioridad}`}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="suave c-pequeno">Sin resultados. Los códigos dados de baja en el CNIE V 3.0 no se pueden usar.</p>
      )}
      {elegido && (
        <div className="c-cnie-elegido">
          <p><strong>Nuevo:</strong> {vistaPrevia}</p>
          <input placeholder="Motivo de la corrección (queda en la bitácora)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} aria-label="Motivo de la corrección" />
          <div className="c-botones">
            <button className="c-boton" disabled={ocupado || elegido.codigo === c?.incidente?.codigo} onClick={() => hacer({ accion: 'reclasificar', codigoCnie: elegido.codigo, ...(motivo.trim() && { motivo: motivo.trim() }) }, () => { setElegido(null); setBusqueda(''); setMotivo(''); })}>Guardar código</button>
            <button className="c-boton-sec" onClick={() => setElegido(null)}>Cambiar</button>
          </div>
        </div>
      )}
    </div>
  );
}

function TablaCnie({ titulo, grupos }: { titulo: string; grupos: GrupoCnie[] }) {
  return (
    <div className="c-tabla-desliza">
    <table className="c-tiempos" aria-label={titulo}>
      <thead><tr><th scope="col">{titulo}</th><th scope="col">Reportes</th><th scope="col">Quejas</th><th scope="col">Llegada promedio</th><th scope="col">En meta</th></tr></thead>
      <tbody>
        {grupos.map((g) => (
          <tr key={g.codigo}>
            <th scope="row">{g.codigo === 'sin' ? g.nombre : `${g.codigo} ${g.nombre}`}</th>
            <td>{g.reportes}</td>
            <td>{g.quejas ? <span className="c-chip c-chip-alerta">{g.quejas}</span> : 0}</td>
            <td>{g.llegada.promedioSegundos == null ? '—' : duracionTexto(g.llegada.promedioSegundos)}</td>
            <td>{g.llegada.enMeta == null ? '—' : <span className={`c-chip ${g.llegada.enMeta >= 90 ? 'c-chip-ok' : g.llegada.enMeta >= 70 ? 'c-chip-aviso' : 'c-chip-alerta'}`}>{`${g.llegada.enMeta}%`}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

/** Tabla de tiempos de respuesta del folio (va dentro de la sección «Tiempos» del detalle). */
function Tiempos({ t }: { t: Reporte['tiempos'] }) {
  return (
    <table className="c-tiempos" aria-label="Tiempos de respuesta">
      <thead><tr><th scope="col">Etapa</th><th scope="col">Tiempo</th><th scope="col">Meta</th><th scope="col">Estado</th></tr></thead>
      <tbody>
        {t.etapas.map((e) => (
          <tr key={e.id} className={`t-${e.estado}`}>
            <th scope="row">{e.nombre}</th>
            <td>{e.segundos == null ? '—' : duracionTexto(e.segundos)}</td>
            <td>{duracionTexto(e.metaSegundos)}</td>
            <td><span className={`c-chip t-chip-${e.estado}`}>{e.simultanea ? 'Mismo paso que la anterior' : ESTADO_ETAPA[e.estado]}</span></td>
          </tr>
        ))}
        <tr className={`t-${t.llegada.estado} c-total`}>
          <th scope="row">Llegada total</th>
          <td>{t.llegada.segundos == null ? '—' : duracionTexto(t.llegada.segundos)}</td>
          <td>{duracionTexto(t.llegada.metaSegundos)}</td>
          <td><span className={`c-chip t-chip-${t.llegada.estado}`}>{ESTADO_ETAPA[t.llegada.estado]}</span></td>
        </tr>
      </tbody>
    </table>
  );
}

/** Todas las unidades con su GPS (AVL) en el mapa. */
function VistaUnidades({ unidades, reportes, nombreCad, form }: { unidades: UnidadDisponible[]; reportes: Reporte[]; nombreCad: (id: string) => string; form?: React.ReactNode }) {
  const [cad, setCad] = useState('');
  const visibles = unidades.filter((u) => (!cad || u.cadId === cad) && u.activa !== false);
  const cads = [...new Set(unidades.map((u) => u.cadId))];
  const activos = reportes.filter((r) => !esFinal(r.estado) && (!cad || r.cadId === cad));
  return (
    <section className="c-panel" aria-label="Unidades con GPS">
      <div className="c-fila">
        <h2>Unidades (GPS en vivo)</h2>
        <select value={cad} onChange={(e) => setCad(e.target.value)} aria-label="Filtrar por CAD">
          <option value="">Todos los CAD</option>
          {cads.map((c) => <option key={c} value={c}>{nombreCad(c)}</option>)}
        </select>
      </div>
      {form}
      <Mapa
        reporte={activos[0]?.ubicacion ?? null}
        etiquetaReporte={activos[0] ? `${activos[0].incidente} (${activos[0].folio})` : undefined}
        unidades={visibles.filter((u) => u.posicion).map((u) => ({ id: u.unidadId, etiqueta: u.etiqueta, lat: u.posicion!.lat, lng: u.posicion!.lng, ocupada: !!u.ocupadaEn }))}
        alto={360}
        titulo="Mapa con la posición GPS de las unidades"
      />
      <div className="c-tabla-desliza">
      <table className="c-tiempos c-unidades">
        <thead><tr><th scope="col">Unidad</th><th scope="col">CAD</th><th scope="col">Estado</th><th scope="col">GPS</th></tr></thead>
        <tbody>
          {visibles.map((u) => (
            <tr key={u.unidadId}>
              <th scope="row">{u.etiqueta}<div className="suave c-pequeno">{`${tipoDeUnidad(u.tipo)} · ${CORPORACION[u.corporacion] ?? u.corporacion}`}</div></th>
              <td>{nombreCad(u.cadId)}</td>
              <td>{u.ocupadaEn ? <span className="c-chip">{`Atiende ${u.ocupadaEn}`}</span> : <span className="c-chip c-chip-ok">Libre</span>}</td>
              <td className="c-pequeno">{u.posicion ? `${u.posicion.lat.toFixed(4)}, ${u.posicion.lng.toFixed(4)}` : 'Sin señal'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}

/** Tablero: tiempo por etapa contra su meta, cumplimiento, calificaciones y quejas. */
function VistaTiempos({ token, ahora, nombreCad, alAbrir }: { token: string; ahora: number; nombreCad: (id: string) => string; alAbrir: (folio: string) => void }) {
  const [t, setT] = useState<Tablero | null>(null);
  const [error, setError] = useState('');
  const cada5 = Math.floor(ahora / 5000);
  useEffect(() => { api.tiempos(token).then(setT).catch((e) => setError(mensajeDe(e))); }, [token, cada5]);
  if (error) return <div className="c-panel"><div className="estado estado-error" role="alert"><h3>No se pudo cargar el tablero</h3><p>{error}</p><button className="c-boton" onClick={() => { setError(''); api.tiempos(token).then(setT).catch((e) => setError(mensajeDe(e))); }}>Reintentar</button></div></div>;
  if (!t) return <div className="c-panel" aria-busy="true"><div className="c-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="esqueleto c-esq-kpi" />)}</div><div className="esqueleto c-esq-tabla" /><span className="solo-lector">Cargando tablero…</span></div>;
  const quejas = t.reportes.filter((r) => r.opinion?.queja);
  return (
    <section className="c-panel" aria-label="Tablero de tiempos de respuesta">
      <div className="c-fila">
        <h2>Tiempos de respuesta</h2>
      </div>
      <div className="c-kpis">
        <div className="c-kpi"><strong>{t.reportes.length}</strong><span>reportes</span></div>
        <div className="c-kpi"><strong>{t.resumen.find((x) => x.id === 'llegada')?.enMeta ?? '—'}{t.resumen.find((x) => x.id === 'llegada')?.enMeta != null ? '%' : ''}</strong><span>llegadas en meta</span></div>
        <div className="c-kpi"><strong>{t.calificacionPromedio ?? '—'}</strong><span>calificación (1 a 5)</span></div>
        <div className={`c-kpi ${t.quejas ? 'alerta' : ''}`}><strong>{t.quejas}</strong><span>quejas</span></div>
      </div>
      <div className="c-tarjeta">
        <div className="c-tabla-desliza">
        <table className="c-tiempos">
          <thead><tr><th scope="col">Etapa</th><th scope="col">Promedio</th><th scope="col">Mediana</th><th scope="col">Meta (alta / media / baja)</th><th scope="col">En meta</th></tr></thead>
          <tbody>
            {t.resumen.map((x) => {
              const metas = x.id === 'llegada' ? t.metas.llegada : t.metas.etapas[x.id];
              return (
                <tr key={x.id}>
                  <th scope="row">{x.nombre}<div className="suave c-pequeno">{`${x.n} ${x.n === 1 ? 'medido' : 'medidos'}${x.sinMedir ? ` · ${x.sinMedir} en el mismo paso que la etapa anterior, sin tiempo propio` : ''}`}</div></th>
                  <td>{x.promedioSegundos == null ? '—' : duracionTexto(x.promedioSegundos)}</td>
                  <td>{x.medianaSegundos == null ? '—' : duracionTexto(x.medianaSegundos)}</td>
                  <td className="c-pequeno">{`${duracionTexto(metas.alta)} / ${duracionTexto(metas.media)} / ${duracionTexto(metas.baja)}`}</td>
                  <td>{x.enMeta == null ? '—' : <span className={`c-chip ${x.enMeta >= 90 ? 'c-chip-ok' : x.enMeta >= 70 ? 'c-chip-aviso' : 'c-chip-alerta'}`}>{`${x.enMeta}%`}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      <div className="c-tarjeta" data-testid="tablero-cnie">
        <h3>Por tipo y subtipo del CNIE</h3>
        {t.reportes.length ? (
          <div className="c-rejilla c-rejilla-cnie">
            <TablaCnie titulo="Tipo" grupos={t.porCnie.tipos} />
            <TablaCnie titulo="Subtipo" grupos={t.porCnie.subtipos} />
          </div>
        ) : <p className="suave">Aún no hay reportes.</p>}
      </div>
      <div className="c-tarjeta">
        <h3>Quejas y calificaciones</h3>
        {!t.reportes.some((r) => r.opinion) && <p className="suave">Aún no hay calificaciones. El ciudadano califica cuando su reporte termina.</p>}
        <ul className="c-lista-plana">
          {[...quejas, ...t.reportes.filter((r) => r.opinion && !r.opinion.queja)].map((r) => (
            <li key={r.folio}>
              <div className="c-linea">
                <button className="c-enlace" onClick={() => alAbrir(r.folio)}>{r.folio}</button>
                <span>{`· ${nombreCad(r.cadId)} · ${'★'.repeat(r.opinion!.calificacion)}${'☆'.repeat(5 - r.opinion!.calificacion)} · ${LLEGO[r.opinion!.llegoUnidad]}`}</span>
                {r.opinion!.queja && <span className="c-chip c-chip-alerta">Queja</span>}
              </div>
              {r.opinion!.comentario && <div className="suave c-pequeno">{`“${r.opinion!.comentario}”`}</div>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Hora actual de Querétaro (America/Mexico_City) en el encabezado; se actualiza cada segundo. */
function Reloj() {
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => { setAhora(Date.now()); const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (ahora === null) return null;
  return (
    <time className="c-reloj" dateTime={new Date(ahora).toISOString()} data-testid="reloj" title={`Hora actual de Querétaro (${ZONA_HORARIA})`}>
      {`${horaLocal(ahora, true)} · Querétaro`}
    </time>
  );
}

/** Velocidad del reloj de la demo (×1 tiempo real, ×10 acelerado). */
function Velocidad() {
  const [v, setV] = useState(1);
  useEffect(() => { setV(demo.velocidad()); return demo.escuchar(() => setV(demo.velocidad())); }, []);
  return (
    <label className="c-velocidad">{'Simulación: '}
      <select value={v} onChange={(e) => demo.fijarVelocidad(Number(e.target.value))} aria-label="Velocidad de la demo">
        <option value={1}>real (×1)</option>
        <option value={10}>acelerado (×10)</option>
      </select>
    </label>
  );
}
