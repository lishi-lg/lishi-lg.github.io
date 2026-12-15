import { db, auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import { pintarTexto } from "./texto.js";
import {
  doc,
  getDoc,
  collection,
  query,
  orderBy,
  getDocs,
  where,
  addDoc,
  serverTimestamp,
  setDoc,
  increment
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

document.getElementById("year").textContent = new Date().getFullYear();

// Los enlaces del perfil (github, correo...) también sirven en los textos de los tutoriales
let enlacesPerfil = {};

async function loadProfile() {
  const snap = await getDoc(doc(db, "profile", "info"));
  if (!snap.exists()) return {};

  const data = snap.data();
  if (data.name) document.getElementById("profile-name").textContent = data.name;
  const links = data.links || {};
  enlacesPerfil = links;
  // la frase de bienvenida y el "Sobre mí" pueden llevar enlaces dentro del texto
  const enFrase = pintarTexto(document.getElementById("profile-tagline"), data.tagline || "", links, { parrafos: false });
  const enBio = pintarTexto(document.getElementById("profile-bio"), data.bio || "", links);

  if (data.photoUrl) {
    const img = document.getElementById("profile-photo");
    img.src = data.photoUrl;
    img.hidden = false;
  }

  const linksEl = document.getElementById("profile-links");
  Object.entries(links).forEach(([label, url]) => {
    // si el enlace ya sale dentro del texto, no se repite abajo
    if (!url || enFrase.usados.has(label) || enBio.usados.has(label)) return;
    const a = document.createElement("a");
    a.href = label === "Correo" && !url.startsWith("mailto:") ? "mailto:" + url : url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    linksEl.appendChild(a);
  });
  return links;
}

function createProjectCard(project, links, projectId) {
  const card = document.createElement("article");
  card.className = "project-card";

  if (project.imageUrl) {
    const img = document.createElement("img");
    img.src = project.imageUrl;
    img.alt = ""; // el título ya dice qué proyecto es
    card.appendChild(img);
  }

  const body = document.createElement("div");
  body.className = "project-card-body";

  // si el proyecto tiene enlace, el propio título es el enlace
  const title = document.createElement("h3");
  if (project.link) {
    const link = document.createElement("a");
    link.href = project.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = project.title || project.link;
    title.appendChild(link);
  } else {
    title.textContent = project.title || "";
  }
  body.appendChild(title);

  const desc = document.createElement("p");
  pintarTexto(desc, project.description || "", links, { parrafos: false });
  body.appendChild(desc);

  // debajo de cada proyecto, el mismo bloque de estrellas y comentario que en los tutoriales
  // (en la vista previa un proyecto oculto no se puede valorar: la regla solo admite proyectos visibles)
  if (!project.oculto) body.appendChild(crearOpinionProyecto(project, projectId));

  card.appendChild(body);
  return card;
}

// ================== OPINIÓN DE UN PROYECTO: ESTRELLAS Y COMENTARIO ==================
// Se guarda en la colección proj_feedback (solo se puede escribir; la lee únicamente el panel de Leslie).
// Mismos frenos que en los tutoriales: casilla trampa, 30 s entre envíos y tope de 500 caracteres.
const PFB_ESPERA_MS = 30000;
const ESTRELLAS_TEXTO = [
  "1 estrella, mala",
  "2 estrellas, regular",
  "3 estrellas, bien",
  "4 estrellas, muy bien",
  "5 estrellas, excelente"
];

function crearOpinionProyecto(proyecto, projectId) {
  const detalles = document.createElement("details");
  detalles.className = "fb-proyecto";

  const resumen = document.createElement("summary");
  resumen.textContent = "Calificar y comentar este proyecto";
  detalles.appendChild(resumen);

  const form = document.createElement("form");
  form.className = "fb-form";
  form.noValidate = true;

  const titulo = document.createElement("h4");
  titulo.textContent = "Tu opinión sobre: " + (proyecto.title || "este proyecto");
  form.appendChild(titulo);

  const ayuda = document.createElement("p");
  ayuda.className = "fb-ayuda";
  ayuda.textContent = "Solo la leo yo. No te pido nombre ni correo.";
  form.appendChild(ayuda);

  const grupo = document.createElement("fieldset");
  grupo.className = "fb-estrellas";
  const leyenda = document.createElement("legend");
  leyenda.textContent = "Valoración de 1 a 5 estrellas";
  grupo.appendChild(leyenda);
  const nombreEstrellas = "estrellas-" + projectId;
  ESTRELLAS_TEXTO.forEach((texto, i) => {
    const etiqueta = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = nombreEstrellas;
    radio.value = String(i + 1);
    etiqueta.append(radio, document.createTextNode(" " + texto));
    grupo.appendChild(etiqueta);
  });
  form.appendChild(grupo);

  const etiquetaComentario = document.createElement("label");
  etiquetaComentario.textContent = "Comentario (opcional, hasta 500 caracteres)";
  const comentario = document.createElement("textarea");
  comentario.rows = 4;
  comentario.maxLength = 500;
  etiquetaComentario.appendChild(comentario);
  form.appendChild(etiquetaComentario);

  const trampa = document.createElement("div");
  trampa.className = "fb-trampa";
  trampa.setAttribute("aria-hidden", "true");
  const trampaEtiqueta = document.createElement("label");
  trampaEtiqueta.append(document.createTextNode("No rellenes este campo "));
  const trampaCampo = document.createElement("input");
  trampaCampo.type = "text";
  trampaCampo.tabIndex = -1;
  trampaCampo.autocomplete = "off";
  trampaEtiqueta.appendChild(trampaCampo);
  trampa.appendChild(trampaEtiqueta);
  form.appendChild(trampa);

  const enviar = document.createElement("button");
  enviar.type = "submit";
  enviar.textContent = "Enviar opinión";
  form.appendChild(enviar);

  const estado = document.createElement("p");
  estado.className = "status-msg";
  estado.setAttribute("role", "status");
  form.appendChild(estado);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const marcada = form.querySelector('input[name="' + nombreEstrellas + '"]:checked');
    if (!marcada) {
      estado.textContent = "Elige de 1 a 5 estrellas antes de enviar.";
      form.querySelector('input[name="' + nombreEstrellas + '"]').focus();
      return;
    }
    // casilla trampa: un bot la rellena; se responde como si fuera bien y no se guarda nada
    if (trampaCampo.value) {
      estado.textContent = "Gracias, tu opinión se ha enviado.";
      form.reset();
      return;
    }
    let ultimo = 0;
    try { ultimo = Number(localStorage.getItem("pfb_ultimo")) || 0; } catch (_) { /* sin almacenamiento: no hay límite local */ }
    const faltan = Math.ceil((ultimo + PFB_ESPERA_MS - Date.now()) / 1000);
    if (faltan > 0) {
      estado.textContent = "Espera " + faltan + " segundos antes de enviar otra opinión.";
      return;
    }
    enviar.disabled = true;
    estado.textContent = "Enviando…";
    try {
      await addDoc(collection(db, "proj_feedback"), {
        projectId: projectId,
        projectTitle: proyecto.title || "",
        stars: Number(marcada.value),
        comment: comentario.value.trim().slice(0, 500),
        createdAt: serverTimestamp()
      });
      try { localStorage.setItem("pfb_ultimo", String(Date.now())); } catch (_) { /* nada */ }
      form.reset();
      estado.textContent = "Gracias, tu opinión se ha enviado.";
    } catch (err) {
      console.error("Error enviando la opinión del proyecto:", err);
      estado.textContent = "No se pudo enviar ahora. Inténtalo de nuevo en un rato.";
    } finally {
      enviar.disabled = false;
    }
  });

  detalles.appendChild(form);
  return detalles;
}

async function loadProjects(links) {
  const grid = document.getElementById("projects-grid");
  const docsProy = (await leerColeccion("projects")).filter(esVisible);

  if (!docsProy.length) {
    document.getElementById("projects-empty").hidden = false;
    return;
  }

  docsProy.forEach((docSnap) => {
    const proyecto = docSnap.data();
    if (VISTA_PREVIA && proyecto.oculto) proyecto.title = (proyecto.title || proyecto.link || "") + " (oculto)";
    grid.appendChild(createProjectCard(proyecto, links, docSnap.id));
  });
}

// ================== TUTORIALES ==================
// Modelo: categorías (tut_categories) > tutoriales (tut_tutorials) > capítulos (tut_chapters).
// La página de una categoría lleva dos cuadros combinados y UN reproductor:
// eliges tutorial, eliges capítulo, y con el botón Ir (o Enter) se carga el audio bajo demanda.
const selTutorial = document.getElementById("sel-tutorial");
const selCapitulo = document.getElementById("sel-capitulo");
const player = document.getElementById("tut-player");
const tutEstado = document.getElementById("tut-estado");
// descripción del tutorial elegido: sale justo debajo del cuadro "¿Qué tutorial?" y el lector la anuncia al cambiar
const tutDesc = document.createElement("p");
tutDesc.id = "tut-desc";
tutDesc.setAttribute("aria-live", "polite");
tutDesc.hidden = true;
selTutorial.after(tutDesc);
let descripcionesTutorial = {};
function mostrarDescripcionTutorial(id) {
  const texto = descripcionesTutorial[id] || "";
  tutDesc.hidden = !texto;
  pintarTexto(tutDesc, texto, enlacesPerfil, { parrafos: false });
}
// Borradores: lo que lleva "oculto" no lo ve el público. Con ?vista=1 y la sesión del panel abierta en este navegador, Leslie lo ve todo.
const PIDE_VISTA = new URLSearchParams(location.search).has("vista");
let VISTA_PREVIA = false;
if (PIDE_VISTA) {
  // si no hay sesión (o el navegador tarda en decirlo), la página sale como la ve el público, nunca vacía
  VISTA_PREVIA = await new Promise((resolve) => {
    const plazo = setTimeout(() => resolve(false), 4000);
    const dejarDeEscuchar = onAuthStateChanged(auth, (usuario) => { clearTimeout(plazo); dejarDeEscuchar(); resolve(!!usuario); }, () => { clearTimeout(plazo); resolve(false); });
  });
  const avisoVista = document.createElement("p");
  avisoVista.id = "vista-aviso";
  avisoVista.className = "status-msg";
  avisoVista.setAttribute("role", "status");
  document.getElementById("contenido").before(avisoVista);
  setTimeout(() => {
    avisoVista.textContent = VISTA_PREVIA
      ? "Vista previa: estás viendo también los borradores, es decir, lo que está oculto y las categorías o tutoriales vacíos. Los visitantes normales no lo ven."
      : "Ahora ves la página igual que cualquier visitante. Para ver también los borradores, abre antes el panel de administración (admin.html) en este mismo navegador, entra con tu correo y contraseña, y vuelve a abrir esta dirección.";
  }, 600);
}
const esVisible = (d) => VISTA_PREVIA || !d.data().oculto;
const marcaOculto = (d) => (VISTA_PREVIA && d.data().oculto ? " (oculto)" : "");
// el público pide solo lo no oculto (así lo exigen las reglas); con sesión y vista previa, todo
async function leerColeccion(nombre) {
  const col = collection(db, nombre);
  const publica = () => getDocs(query(col, where("oculto", "==", false)));
  let snap;
  if (VISTA_PREVIA) {
    try {
      snap = await getDocs(query(col, orderBy("order", "asc")));
    } catch (err) {
      // sesión caducada o sin permiso: se cae a lo público en vez de dejar la página vacía
      console.error("Vista previa sin permiso, se muestra lo público:", err);
      VISTA_PREVIA = false;
      snap = await publica();
    }
  } else {
    snap = await publica();
  }
  return snap.docs.slice().sort((a, b) => (a.data().order || 0) - (b.data().order || 0));
}
// tutoriales (con al menos un capítulo visible) y capítulos visibles; en vista previa, todo
async function cargarArbol() {
  const [todosTut, todosCap] = await Promise.all([leerColeccion("tut_tutorials"), leerColeccion("tut_chapters")]);
  const caps = todosCap.filter(esVisible);
  const tuts = todosTut.filter(esVisible).filter((t) => VISTA_PREVIA || caps.some((c) => c.data().tutorialId === t.id));
  return { tuts, caps };
}

let catActual = null;
let capitulosPorTutorial = {};

async function loadCategorias() {
  const grid = document.getElementById("tut-grid");
  const [todasCats, arbol] = await Promise.all([leerColeccion("tut_categories"), cargarArbol()]);
  // La categoría de Novedades no sale en Mis tutoriales: tiene su propia sección (abajo).
  catNovedades = todasCats.find((d) => d.data().novedades === true && esVisible(d)) || null;
  const docsCats = todasCats.filter(esVisible).filter((d) => d.data().novedades !== true)
    .filter((d) => VISTA_PREVIA || arbol.tuts.some((t) => t.data().categoryId === d.id));

  if (!docsCats.length) {
    document.getElementById("tut-empty").hidden = false;
  }

  docsCats.forEach((docSnap) => {
    const c = docSnap.data();
    const card = document.createElement("article");
    card.className = "project-card";
    const body = document.createElement("div");
    body.className = "project-card-body";
    const title = document.createElement("h3");
    const link = document.createElement("a");
    link.href = "#tutorial/" + docSnap.id;
    link.textContent = (c.title || "") + marcaOculto(docSnap);
    title.appendChild(link);
    body.appendChild(title);
    if (c.intro) {
      const desc = document.createElement("p");
      pintarTexto(desc, c.intro, enlacesPerfil, { parrafos: false });
      body.appendChild(desc);
    }
    card.appendChild(body);
    grid.appendChild(card);
  });

  await pintarNovedades(arbol);
}

// ================== NOVEDADES ==================
// Sección aparte del tutorial de iniciación: cada versión nueva se suma aquí sin regrabar el resto.
// Los datos son los mismos del tutorial (tut_categories > tut_tutorials > tut_chapters);
// la categoría que lleva "novedades: true" es la que alimenta esta sección, y no aparece en Mis tutoriales.
let catNovedades = null;

async function pintarNovedades(arbol) {
  const menu = document.getElementById("menu-novedades");
  const aviso = document.getElementById("aviso-novedades");
  const intro = document.getElementById("nov-intro");
  const avisoSeccion = document.getElementById("nov-aviso");
  const contenedor = document.getElementById("nov-versiones");
  const vacio = document.getElementById("nov-vacio");
  const titulo = document.getElementById("nov-titulo");
  contenedor.replaceChildren();

  if (!catNovedades) {
    menu.hidden = true;
    aviso.hidden = true;
    vacio.hidden = false;
    return;
  }

  const c = catNovedades.data();
  titulo.textContent = (c.title || "Novedades de Puerto Bravo") + marcaOculto(catNovedades);
  pintarTexto(intro, c.intro || "", enlacesPerfil);
  avisoSeccion.hidden = !c.aviso;
  avisoSeccion.textContent = c.aviso || "";

  const versiones = arbol.tuts.filter((d) => d.data().categoryId === catNovedades.id);
  const capsDe = (id) => arbol.caps.filter((k) => k.data().tutorialId === id);
  const conAudio = versiones.some((v) => capsDe(v.id).some((k) => k.data().audioUrl));

  versiones.forEach((v) => {
    const d = v.data();
    const art = document.createElement("article");
    art.className = "nov-version";

    const h3 = document.createElement("h3");
    h3.textContent = (d.title || "") + marcaOculto(v);
    art.appendChild(h3);

    if (d.description) {
      const p = document.createElement("p");
      pintarTexto(p, d.description, enlacesPerfil, { parrafos: false });
      art.appendChild(p);
    }

    const suyos = capsDe(v.id);
    if (suyos.length) {
      const lista = document.createElement("ul");
      lista.className = "nov-audios";
      suyos.forEach((k) => {
        const kd = k.data();
        const li = document.createElement("li");
        const boton = document.createElement("button");
        boton.type = "button";
        boton.textContent = (kd.title || "Audio") + marcaOculto(k);
        if (kd.audioUrl) {
          boton.addEventListener("click", () => {
            const reproductor = document.getElementById("nov-player");
            reproductor.src = kd.audioUrl;
            reproductor.load();
            document.getElementById("nov-estado").textContent = "Audio cargado: " + (kd.title || "") + ". Dale a reproducir en el reproductor.";
            reproductor.focus();
          });
        } else {
          boton.disabled = true;
          boton.append(document.createTextNode(" (audio pendiente)"));
        }
        li.appendChild(boton);
        lista.appendChild(li);
      });
      art.appendChild(lista);
    } else if (VISTA_PREVIA) {
      const p = document.createElement("p");
      p.className = "empty-msg";
      p.textContent = "Esta versión todavía no tiene audios.";
      art.appendChild(p);
    }

    contenedor.appendChild(art);
  });

  vacio.hidden = versiones.length > 0;
  // el menú y el aviso de la portada solo salen cuando hay algo que escuchar (o en la vista previa)
  menu.hidden = !(conAudio || VISTA_PREVIA);
  aviso.hidden = !(conAudio || VISTA_PREVIA);
  if (!aviso.hidden) {
    aviso.replaceChildren();
    aviso.append(document.createTextNode(
      "Nuevo: hay una sección de Novedades de Puerto Bravo en audio, aparte del tutorial de iniciación. " +
      "Ahí cuento lo que trae cada versión, empezando por la 1.8.7. "
    ));
    const enlace = document.createElement("a");
    enlace.href = "#novedades";
    enlace.textContent = "Ir a Novedades";
    aviso.appendChild(enlace);
  }
}

function llenarCapitulos(tutorialId) {
  const caps = capitulosPorTutorial[tutorialId] || [];
  selCapitulo.replaceChildren(...caps.map((d) => {
    const o = document.createElement("option");
    o.value = d.id;
    o.textContent = (d.data().title || "") + marcaOculto(d);
    return o;
  }));
}

async function abrirCategoria(id) {
  catActual = id;
  ocultarOpinion();
  tutEstado.textContent = "Cargando…";
  try {
    const snap = await getDoc(doc(db, "tut_categories", id));
    if (!snap.exists() || (!VISTA_PREVIA && snap.data().oculto)) {
      tutEstado.textContent = "No se encontró esta página de tutoriales.";
      return;
    }
    const c = snap.data();
    const arbol = await cargarArbol();
    const tutoriales = arbol.tuts.filter((d) => d.data().categoryId === id);
    if (!VISTA_PREVIA && !tutoriales.length) {
      tutEstado.textContent = "No se encontró esta página de tutoriales.";
      return;
    }
    document.getElementById("cat-titulo").textContent = "Tutoriales de " + (c.title || "");
    document.title = "Tutoriales de " + (c.title || "") + " — " + TITULO_SITIO;
    pintarTexto(document.getElementById("cat-intro"), c.intro || "", enlacesPerfil);
    const aviso = document.getElementById("cat-aviso");
    aviso.hidden = !c.aviso;
    aviso.textContent = c.aviso || "";

    // traigo los tutoriales y los capítulos de una vez (son pocos) y los reparto por tutorial
    capitulosPorTutorial = {};
    arbol.caps.forEach((d) => {
      const t = d.data().tutorialId;
      (capitulosPorTutorial[t] = capitulosPorTutorial[t] || []).push(d);
    });

    selTutorial.replaceChildren(...tutoriales.map((d) => {
      const o = document.createElement("option");
      o.value = d.id;
      o.textContent = (d.data().title || "") + marcaOculto(d);
      return o;
    }));
    descripcionesTutorial = {};
    tutoriales.forEach((d) => { descripcionesTutorial[d.id] = d.data().description || ""; });
    mostrarDescripcionTutorial(selTutorial.value);
    llenarCapitulos(selTutorial.value);
    tutEstado.textContent = tutoriales.length ? "" : "Esta página todavía no tiene tutoriales.";
  } catch (err) {
    console.error("Error cargando tutoriales:", err);
    if (err && err.code === "permission-denied") { tutEstado.textContent = "No se encontró esta página de tutoriales."; return; }
    tutEstado.textContent = "No se pudieron cargar los tutoriales. Inténtalo de nuevo en un rato.";
  }
}

selTutorial.addEventListener("change", () => {
  mostrarDescripcionTutorial(selTutorial.value);
  llenarCapitulos(selTutorial.value);
});

// El botón Ir (o Enter en el formulario) carga el capítulo elegido en el reproductor
document.getElementById("tut-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const opt = selCapitulo.selectedOptions[0];
  const cap = opt && (capitulosPorTutorial[selTutorial.value] || []).find((d) => d.id === opt.value);
  if (!cap || !cap.data().audioUrl) {
    tutEstado.textContent = "Este capítulo todavía no tiene audio. Elige otro o vuelve en unos días.";
    return;
  }
  player.src = cap.data().audioUrl;
  player.load();
  tutEstado.textContent = "Capítulo cargado: " + (cap.data().title || "") + ". Dale a reproducir en el reproductor.";
  prepararOpinion(cap);
  player.focus();
});

// ================== OPINIÓN: ESTRELLAS Y COMENTARIO ==================
// Se guarda en la colección tut_feedback (solo se puede escribir; la lee únicamente el panel de Leslie).
// Freno de spam: casilla trampa, 30 s entre envíos desde este navegador y tope de 500 caracteres.
const fbForm = document.getElementById("fb-form");
const fbTitulo = document.getElementById("fb-titulo");
const fbEstado = document.getElementById("fb-estado");
const fbEnviar = document.getElementById("fb-enviar");
const fbComentario = document.getElementById("fb-comentario");
const FB_ESPERA_MS = 30000;
let fbCapitulo = null; // { id, tutorialId, titulo } del capítulo cargado en el reproductor

function prepararOpinion(cap) {
  const d = cap.data();
  // en la vista previa un borrador no se puede valorar: la regla solo admite capítulos visibles
  if (d.oculto) { fbForm.hidden = true; fbCapitulo = null; return; }
  fbCapitulo = { id: cap.id, tutorialId: d.tutorialId || "", titulo: d.title || "" };
  fbForm.reset();
  fbEstado.textContent = "";
  fbTitulo.textContent = "Tu opinión sobre: " + fbCapitulo.titulo;
  fbForm.hidden = false;
}

function ocultarOpinion() {
  fbCapitulo = null;
  fbForm.hidden = true;
  fbEstado.textContent = "";
}

fbForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!fbCapitulo) return;
  const marcada = fbForm.querySelector('input[name="fb-estrellas"]:checked');
  if (!marcada) {
    fbEstado.textContent = "Elige de 1 a 5 estrellas antes de enviar.";
    fbForm.querySelector('input[name="fb-estrellas"]').focus();
    return;
  }
  // casilla trampa: un bot la rellena; se responde como si fuera bien y no se guarda nada
  if (document.getElementById("fb-web").value) {
    fbEstado.textContent = "Gracias, tu opinión se ha enviado.";
    fbForm.reset();
    return;
  }
  let ultimo = 0;
  try { ultimo = Number(localStorage.getItem("fb_ultimo")) || 0; } catch (_) { /* sin almacenamiento: no hay límite local */ }
  const faltan = Math.ceil((ultimo + FB_ESPERA_MS - Date.now()) / 1000);
  if (faltan > 0) {
    fbEstado.textContent = "Espera " + faltan + " segundos antes de enviar otra opinión.";
    return;
  }
  fbEnviar.disabled = true;
  fbEstado.textContent = "Enviando…";
  try {
    await addDoc(collection(db, "tut_feedback"), {
      chapterId: fbCapitulo.id,
      tutorialId: fbCapitulo.tutorialId,
      stars: Number(marcada.value),
      comment: fbComentario.value.trim().slice(0, 500),
      createdAt: serverTimestamp()
    });
    try { localStorage.setItem("fb_ultimo", String(Date.now())); } catch (_) { /* nada */ }
    fbForm.reset();
    fbEstado.textContent = "Gracias, tu opinión se ha enviado.";
  } catch (err) {
    console.error("Error enviando la opinión:", err);
    fbEstado.textContent = "No se pudo enviar ahora. Inténtalo de nuevo en un rato.";
  } finally {
    fbEnviar.disabled = false;
  }
});

// ================== CARGA INICIAL ==================
// primero el perfil, porque los textos de proyectos y tutoriales pueden usar sus enlaces (github, correo...)
loadProfile()
  .catch((err) => { console.error("Error cargando perfil:", err); return {}; })
  .then((links) => Promise.all([
    loadProjects(links).catch((err) => console.error("Error cargando proyectos:", err)),
    loadCategorias().catch((err) => console.error("Error cargando tutoriales:", err))
  ]))
  .catch((err) => console.error(err));

// ================== MENÚ Y SECCIONES ==================
// Solo se ve una sección a la vez: portada, Mis proyectos, Mis tutoriales, una página de tutoriales o Sobre mí.
const menuBtn = document.getElementById("menu-btn");
const menuLista = document.getElementById("menu-lista");
const vistas = [...document.querySelectorAll(".vista")];
const TITULO_SITIO = document.title;

function abrirMenu(abrir) {
  menuLista.hidden = !abrir;
  menuBtn.setAttribute("aria-expanded", String(abrir));
}

menuBtn.addEventListener("click", () => {
  const abrir = menuLista.hidden;
  abrirMenu(abrir);
  if (abrir) menuLista.querySelector("a").focus();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !menuLista.hidden) {
    abrirMenu(false);
    menuBtn.focus();
  }
});

document.addEventListener("click", (e) => {
  if (!menuLista.hidden && !e.target.closest(".nav")) abrirMenu(false);
});

// ================== CONTADOR DE VISITAS ==================
// Suma 1 por sección y por día en la colección page_views. Una vez por sesión de pestaña y sección.
// No cuenta si hay sesión del panel abierta ni en vista previa. Solo Leslie puede leerlo (en admin.html).
async function contarVisita(clave, nombre) {
  try {
    if (VISTA_PREVIA) return;
    await auth.authStateReady();
    if (auth.currentUser) return;
    const marca = "visita:" + clave;
    if (sessionStorage.getItem(marca)) return;
    sessionStorage.setItem(marca, "1");
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
    await setDoc(doc(db, "page_views", clave), {
      nombre: String(nombre).slice(0, 80),
      total: increment(1),
      dias: { [dia]: increment(1) },
      ultima: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.warn("No se pudo contar la visita:", err);
  }
}

function mostrarVista(moverFoco) {
  // la página de una categoría de tutoriales usa la dirección #tutorial/<su id>
  const partes = location.hash.slice(1).split("/");
  const id = partes[0];
  const param = partes[1] || "";
  let vista = vistas.find((v) => v.id === id) || vistas[0];
  if (vista.id === "tutorial" && !param) vista = document.getElementById("tutoriales");
  vistas.forEach((v) => (v.hidden = v !== vista));
  menuLista.querySelectorAll("a").forEach((a) => {
    const destino = a.getAttribute("href") === "#" + vista.id ||
      (vista.id === "tutorial" && a.getAttribute("href") === "#tutoriales");
    if (destino) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const titulo = vista.querySelector("h1, h2");
  if (vista.id !== "tutorial") {
    document.title = vista === vistas[0] ? TITULO_SITIO : titulo.textContent + " — " + TITULO_SITIO;
  }
  abrirMenu(false);
  window.scrollTo(0, 0);
  if (vista.id === "tutorial" && param && param !== catActual) abrirCategoria(param);
  if (vista.id === "tutorial") contarVisita("tut-" + param.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60), "Categoría " + param);
  else contarVisita(vista.id, titulo.textContent);
  // al cambiar de sección, el lector empieza a leer desde su título
  if (moverFoco) titulo.focus();
}

window.addEventListener("hashchange", () => mostrarVista(true));
mostrarVista(false);
