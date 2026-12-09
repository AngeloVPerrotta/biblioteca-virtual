/**
 * «¿Qué leo?»: entiende cómo venís (texto libre) y elige un libro de la biblioteca.
 * No usa ninguna API ni manda nada a ningún lado: interpreta el texto con un vocabulario
 * de ánimos y lo cruza con el perfil de cada libro (src/datos/perfiles.json), la hora y el clima.
 */
import lectoresJson from './datos/lectores.json';
import type { Libro } from './datos/tipos';
import { hash, rng } from './util/aleatorio';

export const TONOS = [
  'pensar',
  'emocion',
  'melancolia',
  'liviano',
  'humor',
  'intriga',
  'aventura',
  'oscuro',
  'amor',
  'aprender',
  'impulso',
  'poesia',
  'calma',
] as const;
export type Tono = (typeof TONOS)[number];
type Tonos = Partial<Record<Tono, number>>;

export interface Perfil {
  tonos: Tonos;
  temas: string[];
  /** Qué tan duro es emocionalmente (0 a 1). */
  pesado?: number;
  /** Libro de consulta o estudio: solo aparece si se lo pide por tema o por nombre. */
  referencia?: boolean;
  /** Momentos de la vida o sentimientos para los que este libro es especialmente bueno. */
  momentos?: string[];
  frase: string;
  /** En antologías y libros de cuentos: cada obra de adentro, para recomendar una concreta. */
  obras?: Obra[];
}

/** Una obra dentro de un libro (un cuento, una novela de una antología…). */
export interface Obra {
  titulo: string;
  /** «cuento», «novela corta», «novela», «crónica»… */
  tipo: string;
  largo: 'corto' | 'medio' | 'largo';
  tonos: Tonos;
  frase: string;
  momentos?: string[];
  temas?: string[];
  pesado?: number;
}

/** Grosor equivalente (cm) según el largo de una obra, para comparar con los libros enteros. */
const GROSOR_OBRA = { corto: 1, medio: 1.8, largo: 3.4 } as const;

export interface ContextoLectura {
  /** Hora de Buenos Aires, 0 a 24. */
  hora: number;
  /** Lluvia afuera, 0 a 1. */
  lluvia: number;
}

export interface Recomendacion {
  libro: Libro;
  /** Si el libro es una antología: qué leer concretamente adentro. */
  obra?: { titulo: string; tipo: string };
  /** Frase corta, manuscrita, de por qué este. */
  intro: string;
  porque: string;
}

type Estado = 'releer' | 'nuevo' | 'retomar';

/** Qué libros considerar según si ya los leí. */
export type Cuales = 'todos' | 'sin-leer' | 'empezado' | 'leido';

/** Cómo describen los lectores a un libro en sus reseñas (datos/lectores.json). */
export type Dicho =
  | 'atrapante'
  | 'giros'
  | 'rapido'
  | 'lento'
  | 'denso'
  | 'emotivo'
  | 'triste'
  | 'divertido'
  | 'oscuro'
  | 'miedo'
  | 'bien-escrito'
  | 'reflexivo'
  | 'inspirador'
  | 'practico'
  | 'romantico'
  | 'repetitivo'
  | 'cambia';
type Dichos = Partial<Record<Dicho, number>>;

const LECTORES = (lectoresJson as unknown as { libros: Record<string, Dichos & { obras?: Record<string, Dichos> }> }).libros;

/** Lo de los lectores para un libro entero o para una obra de una antología (lo de la obra manda). */
function dichosDe(libroId: string, obra?: string): Dichos {
  const { obras, ...delLibro } = LECTORES[libroId] ?? {};
  return obra ? { ...delLibro, ...(obras?.[obra] ?? {}) } : delLibro;
}

/** Cómo se dice en la explicación: «Los lectores suelen decir que …». */
const DICHO_FRASE: Record<Dicho, string> = {
  atrapante: 'es atrapante',
  giros: 'tiene giros que no ves venir',
  rapido: 'se lee rápido',
  lento: 'es lento',
  denso: 'es denso',
  emotivo: 'emociona',
  triste: 'es triste',
  divertido: 'es divertido',
  oscuro: 'es oscuro e inquietante',
  miedo: 'da miedo',
  'bien-escrito': 'está muy bien escrito',
  reflexivo: 'te deja pensando',
  inspirador: 'es inspirador',
  practico: 'es práctico',
  romantico: 'es romántico',
  repetitivo: 'es repetitivo',
  cambia: 'te cambia la cabeza',
};

const INTRO_DICHO: Partial<Record<Dicho, string>> = {
  atrapante: 'Algo atrapante',
  giros: 'Con giros',
  rapido: 'Para leer de un tirón',
  emotivo: 'Algo que emociona',
  triste: 'Algo triste',
  divertido: 'Para reírte un poco',
  oscuro: 'Algo oscuro',
  miedo: 'De miedo',
  'bien-escrito': 'Muy bien escrito',
  reflexivo: 'Para pensar un rato',
  inspirador: 'Algo inspirador',
  practico: 'Algo práctico',
  romantico: 'Una historia de amor',
  cambia: 'De los que te cambian la cabeza',
};

/** Lo que va en contra de lo pedido: si querés algo atrapante, mejor que no sea lento. */
const DICHO_CONTRARIO: Partial<Record<Dicho, Dicho[]>> = {
  atrapante: ['lento'],
  rapido: ['denso', 'lento'],
  divertido: ['triste'],
};

interface Efecto {
  /** Lo que dicen los lectores que coincide con lo pedido («atrapante», «con giros»…). */
  dicho?: Dicho;
  t?: Tonos;
  tema?: string;
  /** Un momento de la vida o un sentimiento («sin rumbo», «corazón roto», «etapa nueva»…). */
  momento?: string;
  largo?: 'corto' | 'largo';
  estado?: Estado;
  /** Positivo: quiere algo intenso; negativo: mejor nada muy duro. */
  pesado?: number;
  azar?: number;
}

/**
 * Momentos de la vida y sentimientos: además de mover los tonos, cada uno tiene libros que
 * «saben» de eso (campo `momentos` en perfiles.json) y una frase con la que la biblioteca responde.
 */
const INTRO_MOMENTO: Record<string, string> = {
  perdido: 'Si te sentís un poco perdido',
  empezar: 'Si estás arrancando una etapa nueva',
  ruptura: 'Si estás saliendo de una relación',
  enamorado: 'Si estás enamorado',
  duelo: 'Si estás pasando por una pérdida',
  cabeza: 'Si tenés la cabeza a mil',
  estancado: 'Si te sentís estancado',
  soledad: 'Si te sentís solo',
  nostalgia: 'Si andás nostálgico',
  existencial: 'Si andás con preguntas grandes',
  camino: 'Si estás buscando tu camino',
  agotado: 'Si estás agotado',
  feliz: 'Si estás en una buena racha',
  bronca: 'Si tenés bronca',
  examenes: 'Para cortar un rato con el estudio',
  viaje: 'Para llevar de viaje',
  trabajo: 'Para despejarte del trabajo',
  familia: 'Si estás pensando en tu familia',
  raro: 'Si tuviste un día raro',
  envion: 'Si tenés ganas de arrancar algo',
  bajon: 'Si estás bajoneado',
};

/**
 * Vocabulario: cada entrada tiene raíces (el texto ya va sin tildes y en minúscula).
 * - `=palabra` tiene que coincidir entera.
 * - Con espacios es una frase y se busca tal cual.
 * - El resto es el comienzo de una palabra («trist» sirve para triste, tristeza…).
 * Las frases se buscan primero; después, palabra por palabra gana la primera entrada que coincide.
 */
const VOCABULARIO: [string[], Efecto][] = [
  // Frases
  [['no se', 'ni idea', 'lo que sea', 'elegi vos', 'elegime', 'decidi vos'], { azar: 1 }],
  [['no puedo dormir', 'antes de dormir', 'para dormir'], { t: { calma: 0.8, liviano: 0.5 }, pesado: -0.4 }],
  [['sin pensar', 'cortar la cabeza', 'apagar la cabeza', 'no pensar'], { t: { liviano: 1, humor: 0.3, pensar: -0.6 }, pesado: -0.3 }],
  [['bajar un cambio'], { t: { calma: 1, liviano: 0.4 }, pesado: -0.4 }],
  [['que me atrape', 'no poder soltar', 'no pueda soltar', 'no lo pueda soltar', 'que no pueda parar', 'de un tiron', 'que enganche', 'page turner'], { t: { intriga: 1, aventura: 0.3 }, dicho: 'atrapante' }],
  [['giro final', 'giros inesperados', 'con giros', 'no lo vi venir', 'que no vea venir', 'final inesperado', 'que sorprenda el final'], { t: { intriga: 0.8 }, dicho: 'giros' }],
  [['se lea rapido', 'se lee rapido', 'facil de leer', 'rapido de leer', 'de una sentada'], { dicho: 'rapido', pesado: -0.2 }],
  [['algo triste', 'libro triste', 'historia triste', 'que sea triste'], { t: { melancolia: 0.8, emocion: 0.5 }, dicho: 'triste' }],
  [['me cambie la cabeza', 'me cambie la vida', 'cambie la vida', 'que me marque'], { t: { pensar: 0.6, impulso: 0.4 }, dicho: 'cambia' }],
  [['que me toque', 'me haga llorar', 'que me emocione', 'que me abrace', 'me abrace'], { t: { emocion: 1, melancolia: 0.3, calma: 0.2 }, dicho: 'emotivo' }],
  [['de nuevo', 'otra vez', 'volver a leer', 'ya lei'], { estado: 'releer' }],
  [['nunca lei', 'no lei', 'sin leer', 'algo nuevo'], { estado: 'nuevo' }],
  [['a medias', 'a mitad', 'que deje', 'que empece', 'seguir con'], { estado: 'retomar' }],
  [['poco tiempo', 'un rato', 'sala de espera', 'viaje corto'], { largo: 'corto' }],
  [['fin de semana', 'el finde', 'tengo tiempo', 'tiempo de sobra', 'para semanas'], { largo: 'largo' }],
  [['bien escrito', 'bien escrita'], { t: { poesia: 1 }, dicho: 'bien-escrito' }],
  [['buenos aires'], { tema: 'argentina' }],
  [['inteligencia artificial'], { tema: 'futuro' }],
  [['cultura general', 'que me deje algo'], { t: { aprender: 1, pensar: 0.3 } }],
  [['marco aurelio'], { tema: 'filosofia' }],

  // Momentos de la vida y sentimientos (frases)
  [['me siento perdido', 'me siento perdida', 'sin rumbo', 'no se que hacer con mi vida', 'no se que quiero', 'no encuentro mi lugar', 'fuera de lugar', 'no se quien soy', 'no se a donde voy'], { momento: 'perdido', t: { pensar: 0.6, impulso: 0.5, emocion: 0.4, calma: 0.3 } }],
  [['etapa nueva', 'nueva etapa', 'me mude', 'me estoy mudando', 'cambio de vida', 'nuevo trabajo', 'trabajo nuevo', 'empezar de cero', 'de cero', 'primer ano', 'empiezo la facu', 'empece la facu', 'me recibi', 'nuevo comienzo'], { momento: 'empezar', t: { impulso: 0.8, pensar: 0.3, aventura: 0.3 } }],
  [['corazon roto', 'rompieron el corazon', 'me rompieron', 'me dejaron', 'me dejo', 'me corto', 'corte con', 'termine con', 'mi ex', 'me separe'], { momento: 'ruptura', t: { amor: 0.5, melancolia: 0.6, emocion: 0.5, impulso: 0.3 }, pesado: -0.2 }],
  [['me gusta alguien', 'conoci a alguien', 'estoy saliendo con', 'hay alguien'], { momento: 'enamorado', t: { amor: 1, poesia: 0.4, emocion: 0.3, liviano: 0.2 } }],
  [['perdi a', 'se murio', 'se fue mi', 'extrano a alguien', 'perdida de'], { momento: 'duelo', t: { emocion: 0.8, melancolia: 0.6, calma: 0.5, pensar: 0.4 }, pesado: -0.3 }],
  [['cabeza a mil', 'mil pensamientos', 'miedo al futuro', 'no se que va a pasar', 'mucha presion'], { momento: 'cabeza', t: { calma: 1, pensar: 0.3, liviano: 0.4 }, pesado: -0.5 }],
  [['no avanzo', 'sin motivacion', 'la rutina', 'aburrido de', 'aburrida de', 'quiero cambiar', 'quiero mejorar', 'ponerme las pilas'], { momento: 'estancado', t: { impulso: 1, pensar: 0.3 } }],
  [['me siento solo', 'me siento sola', 'estoy solo', 'estoy sola', 'nadie me entiende', 'sin amigos'], { momento: 'soledad', t: { emocion: 0.7, melancolia: 0.4, calma: 0.3, humor: 0.2 }, pesado: -0.6 }],
  [['mi infancia', 'cuando era chico', 'cuando era chica', 'de chico', 'de chica', 'me estoy haciendo grande', 'cumpli anos'], { momento: 'nostalgia', t: { melancolia: 0.7, emocion: 0.5, poesia: 0.4 } }],
  [['sentido de la vida', 'para que estamos', 'la muerte', 'la felicidad', 'el sentido', 'el tiempo pasa'], { momento: 'existencial', t: { pensar: 1, emocion: 0.3 } }],
  [['mis suenos', 'cumplir mis', 'mi proposito', 'mi camino', 'que quiero ser', 'que estudiar', 'mi lugar en el mundo', 'encontrarme'], { momento: 'camino', t: { impulso: 0.8, aventura: 0.4, pensar: 0.4 } }],
  [['no doy mas', 'necesito un descanso', 'sin energia', 'sin pilas', 'sin animo', 'sin ganas'], { momento: 'agotado', t: { liviano: 0.9, calma: 0.7, humor: 0.4 }, pesado: -0.7 }],
  [['buena racha', 'todo bien', 're bien', 'de buen humor', 'muy bien'], { momento: 'feliz', t: { aventura: 0.6, humor: 0.5, liviano: 0.4, amor: 0.3 } }],
  [['estoy estudiando', 'tengo que rendir', 'estoy rindiendo'], { momento: 'examenes', t: { liviano: 0.7, humor: 0.3, calma: 0.3 }, pesado: -0.4 }],
  [['me voy de viaje', 'de vacaciones', 'la costa', 'en el avion'], { momento: 'viaje', t: { aventura: 0.8, liviano: 0.6, intriga: 0.5 } }],
  [['mi jefe', 'el laburo', 'del laburo', 'el trabajo', 'del trabajo'], { momento: 'trabajo', t: { liviano: 0.6, humor: 0.5, calma: 0.4 } }],
  [['mi viejo', 'mi vieja', 'mis viejos', 'mi familia', 'mi papa', 'mi mama', 'mi hermano', 'mi hermana', 'mis abuelos', 'mi abuelo', 'mi abuela'], { momento: 'familia', tema: 'familia', t: { emocion: 0.6, pensar: 0.3 } }],
  [['dia raro', 'me siento raro', 'me siento rara', 'todo raro'], { momento: 'raro', t: { poesia: 0.7, pensar: 0.4, humor: 0.3 } }],
  [['con todo', 'me siento fuerte', 'con energia', 'con ganas', 'a full'], { momento: 'envion', t: { impulso: 0.7, aventura: 0.6, intriga: 0.3 } }],

  // Momentos y sentimientos (palabras)
  [['perdid', 'desorientad', 'confundid', 'crisis'], { momento: 'perdido', t: { pensar: 0.6, impulso: 0.5, emocion: 0.4, calma: 0.3 } }],
  [['empiezo', 'empezando', 'arranco', 'arrancando', 'mudanza', 'mudarme'], { momento: 'empezar', t: { impulso: 0.8, pensar: 0.3, aventura: 0.3 } }],
  [['ruptura', 'separacion', 'separe', 'cortamos', 'terminamos', 'desamor', 'despecho', 'tusa', '=ex'], { momento: 'ruptura', t: { amor: 0.5, melancolia: 0.6, emocion: 0.5, impulso: 0.3 }, pesado: -0.2 }],
  [['enamor', 'mariposas', 'crush'], { momento: 'enamorado', t: { amor: 1, poesia: 0.4, emocion: 0.3, liviano: 0.2 } }],
  [['=duelo', 'fallec', 'murio', 'muerte'], { momento: 'duelo', t: { emocion: 0.8, melancolia: 0.6, calma: 0.5, pensar: 0.4 }, pesado: -0.3 }],
  [['ansie', 'ansios', 'estres', 'abrum', 'agobi', 'sobrepens', 'overthink', 'incertidumbre', 'preocupad', 'presion'], { momento: 'cabeza', t: { calma: 1, pensar: 0.3, liviano: 0.4 }, pesado: -0.5 }],
  [['estancad', 'procrastin', 'desmotivad', 'aburrid'], { momento: 'estancado', t: { impulso: 1, pensar: 0.3 } }],
  [['soledad', 'aislad', 'incomprendid'], { momento: 'soledad', t: { emocion: 0.7, melancolia: 0.4, calma: 0.3, humor: 0.2 }, pesado: -0.6 }],
  [['nostalg', 'infancia', 'recuerd', 'extran'], { momento: 'nostalgia', t: { melancolia: 0.7, emocion: 0.5, poesia: 0.4 } }],
  [['existencial', 'existenc'], { momento: 'existencial', t: { pensar: 1, emocion: 0.3 } }],
  [['proposito', 'vocacion', 'suenos'], { momento: 'camino', t: { impulso: 0.8, aventura: 0.4, pensar: 0.4 } }],
  [['cansad', 'agotad', 'fundid', 'quemad', 'reventad', 'burnout', 'exhaust'], { momento: 'agotado', t: { liviano: 0.9, calma: 0.7, humor: 0.4 }, pesado: -0.7 }],
  [['feliz', 'contento', 'contenta', 'festej', 'celebr', 'alegr'], { momento: 'feliz', t: { aventura: 0.6, humor: 0.5, liviano: 0.4, amor: 0.3 } }],
  [['enojad', 'bronca', 'injust', 'calient', '=harto', '=harta', 'podrid', 'furi', 'rabia'], { momento: 'bronca', t: { pensar: 0.5, intriga: 0.5, oscuro: 0.3 } }],
  [['parcial', 'examen', 'rendir', '=rindo', '=final', '=finales', 'apuntes'], { momento: 'examenes', t: { liviano: 0.7, humor: 0.3, calma: 0.3 }, pesado: -0.4 }],
  [['vacacion', '=avion', '=playa', 'mochila'], { momento: 'viaje', t: { aventura: 0.8, liviano: 0.6, intriga: 0.5 } }],
  [['laburo', 'trabajo', 'oficina', 'reunion'], { momento: 'trabajo', t: { liviano: 0.6, humor: 0.5, calma: 0.4 } }],
  [['=raro', '=rara'], { momento: 'raro', t: { poesia: 0.7, pensar: 0.4, humor: 0.3 } }],
  [['imparable', 'motivad', 'enchufad'], { momento: 'envion', t: { impulso: 0.7, aventura: 0.6, intriga: 0.3 } }],
  [['trist', 'bajon', 'melancol', 'deprim', 'angust', 'desanim', 'apagad', '=mal', 'vacio', 'desilusion', 'decaid', 'lloro', 'llorando'], { momento: 'bajon', t: { melancolia: 0.6, emocion: 0.5, impulso: 0.3, calma: 0.3 }, pesado: -0.5 }],

  // Ánimos
  [['llor', 'emocion', 'conmov', 'sensibl', 'tiern', 'ternura', '=sentir', 'sentimient', 'emotiv'], { t: { emocion: 1, melancolia: 0.3 }, dicho: 'emotivo' }],
  [['pens', 'reflex', 'profund', 'pregunta', 'cuestion', 'sentido'], { t: { pensar: 1, aprender: 0.2 }, dicho: 'reflexivo' }],
  [['practic', '=util', 'utiles', 'herramient', '=tips', 'consejo'], { t: { aprender: 0.6, impulso: 0.4 }, dicho: 'practico' }],
  [['=lento', '=lenta'], { dicho: 'lento' }],
  [['=denso', '=densa', '=pesado', '=pesada'], { pesado: 0.5, dicho: 'denso' }],
  [['livian', 'ligero', 'ligerit', 'facil', 'simple', 'tranqui', 'relaj', 'descans', 'desconect', '=light', 'pavada', 'entreten', 'pasatiempo', '=leve'], { t: { liviano: 1, humor: 0.3, calma: 0.2 }, pesado: -0.3, dicho: 'rapido' }],
  [['=reir', 'reirme', '=risa', 'risas', 'gracios', 'divert', 'humor', 'chiste', '=joda', 'carcaj', 'comedi', 'absurd'], { t: { humor: 1, liviano: 0.5 }, dicho: 'divertido' }],
  [['atrap', 'engan', 'adict', 'devor'], { t: { intriga: 1, aventura: 0.2 }, dicho: 'atrapante' }],
  [['=giros', '=giro'], { t: { intriga: 0.8 }, dicho: 'giros' }],
  [['suspens', 'misteri', 'intriga', 'enigm'], { t: { intriga: 1, aventura: 0.2 } }],
  [['policial', 'detectiv', 'crimen', 'asesin', 'thriller', 'investig'], { t: { intriga: 1 }, tema: 'policial' }],
  [['aventur', 'viaj', 'escap', 'epic', 'accion', 'tesoro', 'emocionant'], { t: { aventura: 1, intriga: 0.3 } }],
  [['ladron', '=robo', '=robos', '=golpe', 'lupin', 'arsene'], { t: { aventura: 0.8, intriga: 0.5 }, tema: 'lupin' }],
  [['miedo', 'terror', 'horror', 'fantasm', 'sobrenatural', 'escalofr'], { t: { oscuro: 1, intriga: 0.4 }, tema: 'terror', dicho: 'miedo' }],
  [['oscur', 'inquiet', 'perturb', 'macabr', 'sinies', '=sangre', 'tenebr', '=dark', 'retorcid'], { t: { oscuro: 1, intriga: 0.3 }, dicho: 'oscuro' }],
  [['amor', 'romant', 'romance', '=pareja', 'vincul', 'relacion', '=beso', '=besos', 'corazon'], { t: { amor: 1, emocion: 0.3 }, dicho: 'romantico' }],
  [['aprend', 'estudi', 'conocimient', 'entend', 'curios', '=dato', '=datos', '=saber', 'informar', 'ensayo'], { t: { aprender: 1, pensar: 0.3 } }],
  [['motiv', 'inspir', '=animo', 'animarme', 'energi', '=fuerza', 'cambiar', 'crecer', 'mejorar', 'disciplin', 'empuj', 'objetivo', '=meta', '=metas', 'exito', 'emprend', 'arrancar', 'levantar', 'enfoc', 'superar'], { t: { impulso: 1, liviano: 0.2 }, dicho: 'inspirador' }],
  [['poesi', 'poet', '=verso', 'versos', '=bello', 'bella', 'belleza', 'prosa', 'lenguaje', 'literari'], { t: { poesia: 1 }, dicho: 'bien-escrito' }],
  [['=lindo', '=linda', 'algo lindo'], { t: { poesia: 0.5, emocion: 0.4, liviano: 0.3 } }],
  [['calma', '=paz', 'seren', 'nervi', 'medit', 'respir', 'silenci', 'paciencia'], { t: { calma: 1, liviano: 0.4 }, pesado: -0.5 }],
  [['dormir', '=sueno', '=cama', 'insomni'], { t: { calma: 0.7, liviano: 0.5 }, pesado: -0.3 }],
  [['intens', '=fuerte', '=duro', '=dura', 'impact', 'removed'], { t: { emocion: 0.4 }, pesado: 0.7 }],

  // Largo
  [['=corto', '=corta', 'cortit', '=rapido', 'rapidit', '=breve', '=bondi', 'colectivo', '=subte', '=tren', '=ratito'], { largo: 'corto' }],
  [['=largo', '=larga', 'finde', 'atrapante largo'], { largo: 'largo' }],

  // Qué tipo de lectura
  [['releer', 'favorit'], { estado: 'releer' }],
  [['=nuevo', 'pendient', 'distint', 'descubrir'], { estado: 'nuevo' }],
  [['terminar', 'retomar', 'empezad', 'continuar'], { estado: 'retomar' }],
  [['sorprend', 'cualquier', '=random', '=azar', 'sorpresa'], { azar: 1 }],

  // Temas
  [['ajedre', '=chess', '=jaque'], { tema: 'ajedrez', t: { aprender: 0.3 } }],
  [['futbol', '=fulbo', 'cancha', '=pelota', 'mundial', '=messi'], { tema: 'futbol' }],
  [['=plata', 'dinero', 'finanz', 'invert', 'inversion', 'ahorr', 'econom', '=guita'], { tema: 'dinero', t: { aprender: 0.4 } }],
  [['program', 'codigo', 'software', '=dev', 'informatic'], { tema: 'programacion', t: { aprender: 0.4 } }],
  [['cienc', 'biolog', 'fisic', 'natur', 'quimic', '=eureka'], { tema: 'ciencia', t: { aprender: 0.5 } }],
  [['histori', '=pasado', 'antigu'], { tema: 'historia', t: { aprender: 0.4 } }],
  [['argentin', 'porten', '=nacional', '=nuestro', '=nuestra', 'latinoameric'], { tema: 'argentina' }],
  [['dictadura', '=memoria', 'desaparec'], { tema: 'memoria' }],
  [['=dios', '=fe', 'espiritu', 'religi', 'biblia', '=rezar', '=orar', '=alma'], { tema: 'espiritual', t: { calma: 0.3 } }],
  [['psico', 'terap', '=mente', '=cabeza'], { tema: 'psicologia', t: { pensar: 0.3 } }],
  [['filosof', 'estoic', 'sabidur', '=platon'], { tema: 'filosofia', t: { pensar: 0.5 } }],
  [['distop', '=futuro', 'tecnolog', '=ia', 'robot'], { tema: 'futuro', t: { pensar: 0.3 } }],
  [['politic', '=poder', 'estrateg', 'liderazg', '=lider', 'negocio', 'gobiern'], { tema: 'poder' }],
  [['=salud', 'entren', 'gimnas', '=gym', '=comida', 'nutri', '=dieta', 'rutina', 'habito', 'productiv', 'organiz'], { tema: 'habitos', t: { impulso: 0.4 } }],
  [['=facu', 'facultad', '=cbc', '=uba', 'universidad', '=carrera'], { tema: 'facultad', t: { aprender: 0.4 } }],
  [['cuento', 'relato'], { tema: 'cuentos', largo: 'corto' }],
  [['clasic'], { tema: 'clasico' }],
  [['juvenil', 'adolesc'], { tema: 'juvenil' }],
  [['guerra', '=nazi', '=nazis', 'holocaust'], { tema: 'guerra' }],
  [['familia', '=padre', '=madre', 'hermano', 'hermana', '=papa', '=mama'], { tema: 'familia', t: { emocion: 0.3 } }],
  [['amig', '=gente', 'social', 'persuad', 'comunic', 'convencer'], { tema: 'social' }],
];

const NEGACIONES = new Set(['no', 'nada', 'sin', 'ni', 'tampoco', 'evitar', 'evito', 'basta', 'cero']);

/** Palabras de títulos y autores que no alcanzan para decir «quiero ese libro». */
const COMUNES = new Set([
  'para', 'como', 'sobre', 'entre', 'libro', 'libros', 'algo', 'quiero', 'tengo', 'estoy', 'ando', 'leer', 'ganas',
  'dame', 'unos', 'unas', 'este', 'esta', 'esto', 'mucho', 'poco', 'pero', 'porque', 'cuando', 'donde', 'todo', 'toda',
  'todos', 'otra', 'otro', 'mismo', 'desde', 'hasta', 'hace', 'hacer', 'noche', 'vida', 'hombre', 'mundo', 'arte',
  'lluvia', 'fuego', 'cosas', 'gente', 'normal', 'nieve', 'viento', 'nombre', 'sentido', 'cristal', 'historia',
  'principio', 'biblioteca', 'mujer', 'chica', 'cartas', 'despues', 'volver', 'empezar', 'parte', 'nuestra', 'edicion',
  'completa', 'narrativa', 'lecciones', 'siglo', 'santa', 'verdes', 'sonrisas', 'perdimos', 'existencia', 'personas',
  'influir', 'ganar', 'amigos', 'hueca', 'aguja', 'contra', 'iniciacion', 'gimnasio', 'neuronas', 'permanencia',
  'fundamentos', 'mercado', 'capitales', 'manual', 'especialistas', 'codigo', 'limpio', 'campana', 'feliz', 'rico',
  'busca', 'efimero', 'asumir', 'metodo', 'atomicos', 'habitos', 'vendio', 'monje', 'ladron', 'caballero', 'espera',
  'universidad', 'buenos', 'aires', 'sociedades', 'biblicas', 'unidas', 'informe', 'lado', 'encuentros', 'medianoche',
  'paciente', 'silenciosa', 'princesa', 'conoce', 'imita', 'disfruta', 'ocio', 'padecientes', 'cabalas', 'futbol',
  'barnes', 'schnek', 'george', 'gabriel', 'maria', 'robert', 'julio', 'mario', 'james', 'carlos', 'jose', 'raul',
  'maurice', 'yuval', 'noah', 'sally', 'stephen', 'javier', 'colleen', 'isabel', 'oscar', 'ernesto', 'viktor', 'dale',
  'paulo', 'german', 'ricardo', 'antonio', 'garry', 'alex', 'matt', 'aldous', 'sylvia', 'mariana', 'nicolas', 'beltran',
  'robin', 'rodolfo', 'maximiliano', 'fernanda', 'clear',
]);

const INTRO_TONO: Record<Tono, (c: { lluvia: boolean; noche: boolean }) => string> = {
  pensar: () => 'Para pensar un rato',
  emocion: () => 'Algo que emociona',
  melancolia: (c) => (c.lluvia ? 'Para un día gris' : 'Si estás bajoneado'),
  liviano: () => 'Algo liviano',
  humor: () => 'Para reírte un poco',
  intriga: () => 'Algo que atrapa',
  aventura: () => 'Algo de aventura',
  oscuro: (c) => (c.noche ? 'Algo oscuro para la noche' : 'Algo oscuro'),
  amor: () => 'Una historia de amor',
  aprender: () => 'Para aprender algo',
  impulso: () => 'Para arrancar con ganas',
  poesia: () => 'Por cómo está escrito',
  calma: (c) => (c.noche ? 'Para antes de dormir' : c.lluvia ? 'Algo tranquilo para un día de lluvia' : 'Algo tranquilo'),
};

const INTRO_TEMA: Record<string, string> = {
  ajedrez: 'Sobre ajedrez',
  futbol: 'Sobre fútbol',
  dinero: 'Para ordenar la plata',
  programacion: 'Para programar mejor',
  ciencia: 'Sobre ciencia',
  historia: 'Sobre historia',
  argentina: 'De acá',
  memoria: 'Sobre la memoria',
  espiritual: 'Algo espiritual',
  psicologia: 'Sobre psicología',
  filosofia: 'Sobre filosofía',
  futuro: 'Sobre el futuro',
  poder: 'Sobre el poder',
  habitos: 'Para ordenar la rutina',
  facultad: 'Para la facu',
  cuentos: 'Cuentos cortos',
  clasico: 'Un clásico',
  terror: 'De terror',
  policial: 'Un policial',
  romance: 'Una historia de amor',
  juvenil: 'Juvenil',
  lupin: 'Más de Lupin',
  guerra: 'Sobre la guerra',
  familia: 'Sobre la familia',
  social: 'Para la gente que te rodea',
};

const normalizar = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

interface Pedido {
  tonos: Record<Tono, number>;
  temas: Map<string, number>;
  momentos: Map<string, number>;
  largo: 'corto' | 'largo' | null;
  estado: Estado | null;
  pesado: number;
  azar: number;
  nombres: Set<string>;
  /** Cómo quiere que lo describan los lectores: «atrapante», «con giros»… (negativo: que no lo sea). */
  dichos: Map<Dicho, number>;
  /** Cuántas cosas se entendieron del texto. */
  senales: number;
}

export class Recomendador {
  /** Lo que se puede recomendar: libros enteros u obras dentro de una antología. */
  private readonly candidatos: { clave: string; libro: Libro; perfil: Perfil; obra?: Obra; grosor: number; estado: Libro['estado']; dichos: Dichos }[] = [];
  private readonly indiceNombres = new Map<string, Set<string>>();

  constructor(libros: Libro[], perfiles: Record<string, Perfil | string>) {
    for (const libro of libros) {
      const perfil = perfiles[libro.id];
      if (typeof perfil !== 'object') continue;
      if (!perfil.obras?.length) {
        this.candidatos.push({ clave: libro.id, libro, perfil, grosor: libro.grosor, estado: libro.estado ?? null, dichos: dichosDe(libro.id) });
        continue;
      }
      // Una antología se recomienda obra por obra, cada una con su propio perfil
      perfil.obras.forEach((obra, i) =>
        this.candidatos.push({
          clave: `${libro.id}#${i}`,
          libro,
          obra,
          grosor: GROSOR_OBRA[obra.largo],
          dichos: dichosDe(libro.id, obra.titulo),
          // Cada obra tiene su propio estado: la que leí, la que estoy leyendo, o todavía no
          estado: libro.leidas?.includes(obra.titulo)
            ? 'leido'
            : libro.leyendo === obra.titulo
              ? 'empezado'
              : libro.estado === 'leido'
                ? 'leido'
                : libro.estado === 'empezado'
                  ? 'sin-leer'
                  : (libro.estado ?? null),
          perfil: {
            tonos: obra.tonos,
            temas: [...perfil.temas, ...(obra.temas ?? [])],
            momentos: obra.momentos ?? [],
            pesado: obra.pesado ?? perfil.pesado,
            referencia: perfil.referencia,
            frase: obra.frase,
          },
        }),
      );
    }
    // Autores y palabras distintivas de los títulos (también de cada obra), para «algo de King» o «Rayuela»
    const indexar = (texto: string, clave: string) => {
      for (const p of normalizar(texto).split(' ')) {
        if (p.length < 4 || COMUNES.has(p)) continue;
        const claves = this.indiceNombres.get(p) ?? new Set<string>();
        claves.add(clave);
        this.indiceNombres.set(p, claves);
      }
    };
    for (const c of this.candidatos) {
      indexar(`${c.libro.titulo} ${c.libro.autor}`, c.clave);
      if (c.obra) indexar(c.obra.titulo, c.clave);
    }
    for (const [alias, autor] of [['gabo', 'marquez'], ['lupin', 'leblanc']] as const) {
      const ids = this.indiceNombres.get(autor);
      if (ids) this.indiceNombres.set(alias, ids);
    }
  }

  /** Interpreta el texto libre. */
  private interpretar(texto: string): Pedido {
    const pedido: Pedido = {
      tonos: Object.fromEntries(TONOS.map((t) => [t, 0])) as Record<Tono, number>,
      temas: new Map(),
      momentos: new Map(),
      largo: null,
      estado: null,
      pesado: 0,
      azar: 0,
      nombres: new Set(),
      dichos: new Map(),
      senales: 0,
    };
    const aplicar = (e: Efecto, negado: boolean) => {
      pedido.senales++;
      const signo = negado ? -0.7 : 1;
      if (e.t) for (const [t, v] of Object.entries(e.t) as [Tono, number][]) pedido.tonos[t] += v * signo;
      if (e.tema) pedido.temas.set(e.tema, (pedido.temas.get(e.tema) ?? 0) + (negado ? -1 : 1));
      if (e.momento) pedido.momentos.set(e.momento, (pedido.momentos.get(e.momento) ?? 0) + (negado ? -1 : 1));
      if (e.largo) pedido.largo = negado ? (e.largo === 'corto' ? 'largo' : 'corto') : e.largo;
      if (e.estado) pedido.estado = negado ? (e.estado === 'releer' ? 'nuevo' : null) : e.estado;
      if (e.azar) pedido.azar = Math.max(pedido.azar, negado ? 0 : e.azar);
      if (e.dicho) pedido.dichos.set(e.dicho, (pedido.dichos.get(e.dicho) ?? 0) + (negado ? -1 : 1));
      if (negado) {
        // «nada triste», «sin terror»: además de evitar eso, mejor algo no tan duro
        const t = e.t ?? {};
        if ((t.melancolia ?? 0) > 0.4 || (t.oscuro ?? 0) > 0.4 || (t.emocion ?? 0) > 0.4) pedido.pesado -= 0.4;
        else if ((t.liviano ?? 0) > 0.5) pedido.pesado += 0.3;
      } else if (e.pesado) {
        pedido.pesado += e.pesado;
      }
    };

    let resto = ` ${normalizar(texto)} `;
    // 1) Frases (se buscan enteras y se sacan del texto)
    for (const [raices, efecto] of VOCABULARIO) {
      for (const r of raices) {
        if (!r.includes(' ')) continue;
        const buscado = ` ${r} `;
        let i = resto.indexOf(buscado);
        while (i >= 0) {
          const antes = resto.slice(0, i).trim().split(' ').slice(-2);
          aplicar(efecto, antes.some((p) => NEGACIONES.has(p)) && efecto.azar === undefined);
          resto = `${resto.slice(0, i)} | ${resto.slice(i + buscado.length)}`;
          i = resto.indexOf(buscado);
        }
      }
    }
    // 2) Palabra por palabra, con negación hacia adelante («no quiero nada triste»)
    const palabras = resto.trim().split(' ');
    let negacion = 0;
    for (const p of palabras) {
      if (p === '|') {
        negacion = 0;
        continue;
      }
      if (NEGACIONES.has(p)) {
        negacion = 3;
        continue;
      }
      let entendida = false;
      for (const [raices, efecto] of VOCABULARIO) {
        const coincide = raices.some((r) => !r.includes(' ') && (r.startsWith('=') ? p === r.slice(1) : r.length <= p.length && p.startsWith(r)));
        if (coincide) {
          aplicar(efecto, negacion > 0);
          entendida = true;
          break;
        }
      }
      if (!entendida && p.length >= 4 && !COMUNES.has(p)) {
        const ids = this.indiceNombres.get(p);
        if (ids && negacion === 0) {
          ids.forEach((id) => pedido.nombres.add(id));
          pedido.senales++;
        }
      }
      if (negacion > 0) negacion--;
    }
    return pedido;
  }

  /**
   * Devuelve los libros ordenados del más indicado al menos indicado (hasta 8),
   * cada uno con una frase de por qué. `vuelta` cambia un poco el azar para «otro».
   */
  recomendar(texto: string, ctx: ContextoLectura, vuelta = 0, cuales: Cuales = 'todos'): Recomendacion[] {
    const pedido = this.interpretar(texto);
    const azar = rng(hash(`${normalizar(texto)}#${vuelta}#${Math.floor(Date.now() / 3.6e6)}`));
    const noche = ctx.hora >= 22 || ctx.hora < 6;
    const lluvia = ctx.lluvia > 0.25;
    const entendio = pedido.senales > 0;

    // La hora y el clima tiñen un poco la elección (más si el texto no dice mucho)
    const ambiente: Tonos = {};
    const sumar = (t: Tonos) => {
      for (const [k, v] of Object.entries(t) as [Tono, number][]) ambiente[k] = (ambiente[k] ?? 0) + v;
    };
    if (lluvia) sumar({ melancolia: 0.5, poesia: 0.4, calma: 0.4, intriga: 0.3 });
    if (noche) sumar({ calma: 0.5, oscuro: 0.3, liviano: 0.3 });
    else if (ctx.hora >= 6 && ctx.hora < 12) sumar({ impulso: 0.5, aprender: 0.4, pensar: 0.2 });
    else sumar({ liviano: 0.2, aventura: 0.2, intriga: 0.2 });
    const tieneTono = TONOS.some((t) => pedido.tonos[t] !== 0);
    const especifico = tieneTono || pedido.temas.size > 0 || pedido.nombres.size > 0 || pedido.momentos.size > 0;
    // El sentimiento más fuerte que se entendió, para responderle
    const momentoPrincipal = [...pedido.momentos].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const pesoAmbiente = tieneTono ? 0.08 : 0.3;

    const norma = Math.hypot(...TONOS.map((t) => pedido.tonos[t])) || 1;
    const puntuados = this.candidatos
      .filter(({ libro, estado }) => !libro.prestado && (cuales === 'todos' || estado === cuales))
      .map(({ clave, libro, perfil, obra, grosor, estado, dichos }) => {
        let tono = 0;
        let mejor: Tono | null = null;
        let mejorValor = 0;
        for (const t of TONOS) {
          const v = (pedido.tonos[t] / norma) * (perfil.tonos[t] ?? 0);
          tono += v;
          if (v > mejorValor) {
            mejorValor = v;
            mejor = t;
          }
        }
        let tema = 0;
        let temaPrincipal: string | null = null;
        for (const [k, w] of pedido.temas) {
          if (!perfil.temas.includes(k)) continue;
          tema += w;
          if (w > 0 && !temaPrincipal) temaPrincipal = k;
        }
        let momento = 0;
        for (const [m, w] of pedido.momentos) if (perfil.momentos?.includes(m)) momento += w;
        const porNombre = pedido.nombres.has(clave);
        // Lo que dicen los lectores: si pedís algo atrapante, suben los que la gente describe así
        let lectores = 0;
        let dichoPrincipal: Dicho | null = null;
        let mejorDicho = 0;
        for (const [d, w] of pedido.dichos) {
          const v = dichos[d] ?? 0;
          lectores += w * v * 0.9;
          if (w > 0 && v * w > mejorDicho) {
            mejorDicho = v * w;
            dichoPrincipal = d;
          }
          if (w > 0) for (const c of DICHO_CONTRARIO[d] ?? []) lectores -= w * (dichos[c] ?? 0) * 0.5;
        }
        let total = tono + tema * 0.9 + momento * 0.9 + lectores + (porNombre ? 1.6 : 0);
        if (perfil.referencia && tema <= 0 && !porNombre) total -= 3;

        const g = grosor;
        // Si pidió algo corto (o largo), el grosor pesa en serio: cuanto más se aleja, peor
        if (pedido.largo === 'corto') total += g <= 1.5 ? 0.35 : -(g - 1.5) * 0.6;
        if (pedido.largo === 'largo') total += g >= 2.4 ? 0.35 : -(2.4 - g) * 0.4;
        total += pedido.pesado * (perfil.pesado ?? 0) * 0.8;

        const e = estado ?? null;
        // Con «Cualquiera» la biblioteca prefiere lo empezado y lo no leído
        if (cuales === 'todos') total += e === 'leido' ? -0.35 : e === 'empezado' ? 0.2 : e === 'sin-leer' ? 0.25 : 0;
        if (pedido.estado === 'releer') total += e === 'leido' ? 0.5 : -0.1;
        if (pedido.estado === 'nuevo') total += e === 'sin-leer' ? 0.35 : e === 'leido' ? -0.3 : 0;
        if (pedido.estado === 'retomar') total += e === 'empezado' ? 0.7 : 0;

        for (const t of TONOS) total += (ambiente[t] ?? 0) * (perfil.tonos[t] ?? 0) * pesoAmbiente;
        total += azar() * (0.12 + pedido.azar * 0.9 + (especifico ? 0 : 0.3));

        return { libro, perfil, obra, grosor, estado, dichos, total, mejor, temaPrincipal, porNombre, tono, tema, lectores, dichoPrincipal };
      })
      .sort((a, b) => b.total - a.total);

    // Variedad: que no salgan tres del mismo autor seguidos
    const elegidos: typeof puntuados = [];
    const restantes = [...puntuados];
    while (elegidos.length < 8 && restantes.length) {
      let mejorI = 0;
      let mejorV = -Infinity;
      restantes.forEach((c, i) => {
        const mismoAutor = elegidos.filter((x) => x.libro.autor === c.libro.autor).length;
        const mismoLibro = elegidos.filter((x) => x.libro === c.libro).length;
        const v = c.total - mismoAutor * 0.45 - mismoLibro * 0.5;
        if (v > mejorV) {
          mejorV = v;
          mejorI = i;
        }
      });
      elegidos.push(restantes.splice(mejorI, 1)[0]);
    }

    return elegidos.map((c) => {
      let intro: string;
      if (c.porNombre) intro = 'Como lo pediste';
      else if (momentoPrincipal) intro = INTRO_MOMENTO[momentoPrincipal] ?? 'Para este momento';
      else if (c.dichoPrincipal && c.lectores >= c.tono && INTRO_DICHO[c.dichoPrincipal]) intro = INTRO_DICHO[c.dichoPrincipal]!;
      else if (c.temaPrincipal && c.tema * 0.9 >= c.tono) intro = INTRO_TEMA[c.temaPrincipal] ?? 'Para vos';
      else if (c.mejor) intro = INTRO_TONO[c.mejor]({ lluvia, noche });
      else if (pedido.azar > 0) intro = 'A la suerte';
      else if (pedido.estado === 'releer') intro = 'Para volver a leer';
      else if (pedido.estado === 'retomar') intro = 'Para terminar lo que empezaste';
      else if (pedido.estado === 'nuevo') intro = 'Algo que todavía no leíste';
      else if (pedido.largo === 'corto') intro = 'Corto, para leer de a ratos';
      else if (pedido.largo === 'largo') intro = 'Uno largo';
      else if (!entendio && texto.trim()) intro = 'No te entendí del todo, así que elegí uno';
      else intro = noche ? 'Para esta hora' : lluvia ? 'Para un día de lluvia' : 'Una recomendación';

      const partes = [c.perfil.frase];
      if (c.dichoPrincipal) {
        const muchos = (c.dichos[c.dichoPrincipal] ?? 0) >= 1;
        partes.push(`${muchos ? 'Los lectores suelen decir' : 'Varios lectores dicen'} que ${DICHO_FRASE[c.dichoPrincipal]}.`);
      }
      const e = c.estado;
      if (c.obra) {
        // Dónde está la obra y cómo vas con ella
        const libro = `«${c.libro.titulo}»`;
        if (e === 'empezado') partes.push(`La estás leyendo ahora, en tu ${libro}.`);
        else if (e === 'leido') partes.push(`Ya la leíste, está en tu ${libro}.`);
        else if (c.libro.estado === 'empezado') partes.push(`Está en tu ${libro}, que ya empezaste.`);
        else if (e === 'sin-leer') partes.push(`Está en tu ${libro}, que todavía no empezaste.`);
        else partes.push(`Está en tu ${libro}.`);
      } else if (e === 'empezado') partes.push('Lo dejaste por la mitad, es un buen momento para retomarlo.');
      else if (e === 'sin-leer') partes.push('Todavía no lo leíste.');
      else if (e === 'leido') partes.push('Ya lo leíste, pero da para releerlo.');
      if (pedido.largo === 'corto' && c.grosor <= 1.5) partes.push('Es corto.');
      if (pedido.largo === 'largo' && c.grosor >= 2.4) partes.push('Da para rato.');
      return {
        libro: c.libro,
        obra: c.obra ? { titulo: c.obra.titulo, tipo: c.obra.tipo } : undefined,
        intro,
        porque: partes.join(' '),
      };
    });
  }
}
