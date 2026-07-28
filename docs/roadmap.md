# Roadmap — chatbots-platform

> _Última actualización: julio 2026. Documento vivo: describe la **dirección** del proyecto por fases, no una lista cerrada de tareas. Cada fase tiene una intención, un criterio de salida y las incógnitas que debe resolver._

## Qué es esto

Una plataforma multi-tenant para construir y operar agentes conversacionales de customer support a alto volumen y alta eficiencia. El norte del proyecto es claro: que onboarding de un cliente no toque código, que crear un agente sea configuración, que la plataforma escale por perfil de carga.

Para llegar ahí, **primero hay que construir un agente que funcione**. Las fases tempranas se enfocan en pulir el núcleo —el agentic loop, el harness, las tools, las skills— porque una plataforma de agentes sin un agente sólido es decoración. El razonamiento: no se puede multi-tenantar lo que no existe, no se puede configurar lo que no se ha construido en código al menos una vez, y el harness es el corazón que después se replica por tenant.

Este roadmap recorre el camino: **fases 0–4 construyen el agente y lo llevan a producción; a partir de ahí, el foco se abre hacia la plataforma completa**. Las decisiones de arquitectura (`docs/architecture.md`, `v1-lessons.md`, etc.) son el plano de ese destino y guían las decisiones tempranas para no tener que reescribir después.

## Principios rectores (no negociables)

Heredados del plan original y de las lecciones de v1 (`v1-lessons.md`):

1. **Agent = Model + Harness.** El LLM razona; el harness garantiza. Toda decisión de negocio (aprobar pago, emitir reembolso) vive en código determinista y testeable, no en el modelo.
2. **Un agente, muchas tools, skills bajo demanda.** El ruteo es implícito, turno a turno, con contexto completo. Skills cargan la política de cada dominio solo cuando aplica (progressive disclosure).
3. **Presupuestos duros por conversación.** Turnos, tokens y tool calls acotados. Un agente sin límites es un incidente esperando fecha.
4. **Todo trazable.** Cada tool call, decisión y carga de skill queda en una traza ligada a la conversación.
5. **Nada de dominio de cliente en código.** Vocabulario y política de negocio son datos, no constantes Python. v1 murió de "configuration-in-code disease".
6. **Harness "rippable".** Sin frameworks pesados de agentes; el loop es código propio sobre el SDK del provider.

## Dónde estamos hoy (julio 2026)

| Área | Estado |
|---|---|
| **Fundación** (repo, CI, config, LLM client, Docker dev) | ✅ Completa |
| **Agentic loop** (observe→reason→act, streaming, guardrail de iteraciones) | 🟡 Base sólida y testeada, pero **sin harness**: no valida schema de tool calls, no checa permisos, no aplica presupuestos, no compacta |
| **Tools** | 🟡 `ToolRegistry` + 1 tool (`get_order` BNPL contra el mock). Sin dominio de pagos |
| **Skills / progressive disclosure** | ❌ No existe |
| **Sesiones / persistencia** | 🟡 ADR-0002 aprobado, `memory/db.py` como scaffold, Alembic configurado, **0 migraciones**. El chat sigue siendo single-turn y stateless |
| **Observabilidad** | 🟡 `structlog` + observer in-process + tracing JSONL propio (PRs recientes). **Langfuse planeado pero no integrado** |
| **Memoria semántica (pgvector)** | 🟡 ADR-0003 + capa `memory/` aterrizada fuera del plan original — necesita encaje |
| **Dominio validación de pagos** | ❌ Cero Mistral OCR, sin `rules.py` con dedup, sin `SKILL.md` |
| **Frontend** | 🟡 6 views de ~16 planificadas (`frontend-views.md`) |
| **Mock BNPL** | ✅ Completo (50 usuarios, escenarios de anomalía) — es nuestro sistema externo de prueba |
| **Deploy GCP** | ❌ El job de backend está deshabilitado; los scripts 05/06 aún apuntan al backend Go retirado |

**Lectura:** estamos **sólidamente en la Fase 1**. Fase 0 cerrada, Fase 2 apenas arrancó (infraestructura de tools, no el dominio). El pulso es alto: ~32 PRs en ~9 días.

> **Los `docs/*.md`** describen la plataforma completa (multi-tenancy, api/worker split, OCR/RAG/tools como configuración). Son el **plano objetivo**, no el estado actual: guían las decisiones de hoy para que el camino hacia la plataforma no requiera reescrituras. A medida que cada fase aterriza, los docs se alinean con el código.

## Incógnitas abiertas (decisiones que el roadmap debe ir cerrando)

- **Observabilidad: Langfuse vs. tracing propio.** El plan original dice Langfuse; el código tiene tracing JSONL. ¿adoptamos Langfuse, o formalizamos el propio?
- **Proveedor LLM y OCR.** Anthropic/Claude para razonamiento es el actual; Mistral OCR 4 es lo planeado para el reconocimiento de comprobantes. Confirmar que son roles complementarios, no competencia.
- **Encaje de la memoria pgvector.** Llegó como ADR-0003 sin estar en el plan de fases. ¿es parte de sesiones (Fase 1), o un subsistema aparte?
- **Cuándo introducir multi-tenancy.** ADR-0002 es explícitamente single-tenant ("crecimiento aditivo después"). La plataforma lo requiere; la pregunta es si introducir `tenant_id` temprano (avoid migration pain) o tarde (avoid premature complexity).

---

## Fase 0 — Fundación · ✅ Completa

**Intención:** un servicio desplegable, testeable y observado desde el día uno, aunque solo sepa decir "hola".

**Qué se logró:** repo + CI de calidad (ruff/mypy/pytest/oxlint/vitest), `config.py` con pydantic-settings, cliente LLM con retry/timeout, app factory FastAPI con `/healthz` y `/v1/chat` (+ streaming SSE), Docker dev de los 4 servicios en una sola red, tracing mínimo.

**Criterio de salida (cumplido):** un mensaje entra por el endpoint y vuelve una respuesta del LLM, end-to-end, en el stack dockerizado, con CI verde.

---

## Fase 1 — Harness real y estado de conversación · 🟡 En curso

**Intención:** cerrar la brecha entre el loop actual y el harness del diseño. Que el agente tenga **memoria entre turnos**, **límites duros** y **garantías** sobre lo que ejecuta.

**Dirección de la fase:**
- **Cerrar el harness:** validación de schema de tool calls (pydantic), chequeo de permisos/matriz de riesgo, presupuestos por conversación (turnos, tokens, tool calls) con **escalación a humano** cuando se exceden — no truncado silencioso, ejecución de tools con timeout.
- **Sesiones y persistencia:** aterrizar ADR-0002. Primera migración real, capa de repositorio sobre `memory/db.py`, historial de conversación cargado por turno. Pasar de single-turn stateless a conversaciones con estado.
- **Contexto y compaction (base):** ensamblaje del contexto **stable-first** (system prompt + tool schemas primero, mensaje nuevo al final) para prompt caching; compactación explícita del historial cuando excede umbral, preservando datos capturados y resultados de tools financieras.
- **Trazabilidad decidida:** cerrar la incógnita Langfuse-vs-propio. Trazar por conversación (trace), por turno (span), por tool call (span hijo).
- **Encajar la memoria pgvector:** resolver si la memoria semántica/episódica/procedural vive aquí o se difiere.

**Criterio de salida:** una conversación de varios turnos persiste, el agente respeta sus presupuestos, todo tool call pasa por validación de schema y permisos, y cada paso queda trazado. Tests de nivel 1 (deterministas) verdes en CI.

**Anti-patrón a evitar:** agregar el dominio de pagos antes de que el harness garantice. El harness sin dominio es útil; el dominio sin harness es un incidente.

---

## Fase 2 — Dominio: validación de pagos · ⏳ Próxima

**Intención:** el primer flujo de negocio real. El usuario envía la foto de un comprobante de pago y el agente valida si procede.

**Dirección de la fase:**
- **Cliente Mistral OCR 4** (Document AI mode) con resiliencia: timeout, idempotencia por hash de imagen + referencia, fallback de proveedor.
- **`rules.py` puro y testeable:** montos, dedup, thresholds, política de aprobación/rechazo/revisión. **La validación es código, no una pregunta al LLM.**
- **Tool de validación de pagos** expuesta al agente, con `risk_level` financiero (requiere estado previo válido).
- **`SKILL.md` de comunicación** (30–60 líneas humanas): cómo pedir el comprobante, qué decir cuando falta dato, cómo comunicar un rechazo. Solo lo que el agente se equivoca.
- **Evals de extracción:** comprobantes anonimizados con ground truth, exact match por campo. Umbral de bloqueo definido con datos.

**Criterio de salida:** la tool de validación aprueba/rechaza/reenvía a revisión con precisión medible sobre un dataset real anonimizado, y la skill hace que la comunicación cumpla la rúbrica.

**Anti-patrones:** pedirle al LLM "¿es válido este pago?"; un `SKILL.md` de 300 líneas generado por LLM.

---

## Fase 3 — Producción controlada (single-tenant) · ⏳

**Intención:** poner el agente frente a usuarios reales, con seguridad y supervisión.

**Dirección de la fase:**
- **Canal real** (WhatsApp/Web → API Gateway → Cloud Run). Webhooks con backpressure real.
- **Async para lo lento:** si el OCR excede el umbral, responder "estamos validando" y procesar vía cola (Cloud Tasks) con callback. **Nunca sostener conexión DB a través de una llamada LLM** (lección v1).
- **Audit log inmutable:** cada decisión sobre un pago en tabla append-only.
- **Idempotencia desde el día 1:** dedup por referencia + hash de imagen.
- **Imagen de producción:** Dockerfile multi-stage, slim, non-root; `deploy/gcp` reescrito para despleger `agent-service` (los scripts actuales apuntan al Go retirado).
- **Shadow mode:** un humano revisa el 100% de aprobaciones la primera semana. Criterio de salida = N decisiones consecutivas donde el humano coincidió con el agente.
- **Alertas:** spike de `needs_review`, spike de escalaciones, presupuesto excedido recurrente.

**Criterio de salida:** el agente opera en producción real bajo supervisión humana y las métricas de negocio (containment, tasa de escalación, accuracy de validación, costo por conversación resuelta) se ven.

---

## Fase 4 — Expansión del agente · ⏳

**Intención:** un agente de soporte de verdad, no un validador de pagos. Más dominios, más tools, mejor ruteo.

**Dirección de la fase:**
- **Segunda y tercera tool/skill** (estados de orden, reembolsos, estatus de envío, etc.) consumiendo el mock BNPL ya existente.
- **Evals de tool selection** (la lección del "bug de Cheo"): ¿elige el agente la tool correcta? Umbral de bloqueo de deploy. Cada bug de producción se convierte en caso de eval **antes** de arreglarse.
- **Compaction activada** en conversaciones largas reales.
- **Evals de trayectoria** (semanal + pre-release mayor): conversaciones completas, incluido lo adversarial (prompt injection, imágenes falsas).
- **Más canales** y más flujos de soporte.

**Criterio de salida:** el agente resuelve, sin escalación, una proporción medible y creciente de la demanda de soporte, con un dataset de evals que crece con cada incidente.

---

## Fase 5 — La plataforma · 🔄

**Intención:** con un agente consolidado en producción, escalar el foco hacia la plataforma completa: multi-tenancy real, herramientas de autoría (agents/prompts/tools/skills desde la UI), split api/worker, OCR/RAG como configuración. Es donde los `docs/*.md` dejan de ser el plano objetivo y se vuelven la implementación.

**Dirección de la fase:**
- **Multi-tenancy real:** jerarquía Organization → Workspace, `tenant_id` en cada tabla, RLS como defense-in-depth. Crear un workspace = tenant funcional en cero pasos de código.
- **Split api/worker:** el plano de control (`api`, nunca llama LLMs) separado del plano de datos (`worker`, escala a cero) — partir por perfil de carga, no por dominio (lección v1 de los 6 Cloud Run desde una imagen).
- **OCR como configuración:** extractor = JSON Schema en BD, taxonomía como tabla first-class por workspace, cero código por dominio (`ocr-redesign.md`).
- **Tools declarativas:** catálogo de 4 tipos (HTTP declarativo, expresiones JS sandboxed, catálogo nativo con sync a BD, MCP) — 80% de tools v1 eran HTTP que no merecían código (`tools-redesign.md`).
- **RAG pgvector** por knowledge base, con embedding/chunking/idioma configurables (`rag-design.md`).
- **FinOps:** tabla `usage` con tokens + USD, límites y alertas por plan.
- **Frontend completo:** las ~10 views faltantes (`frontend-views.md`): agents, prompts, tools, skills, knowledge-bases, ocr, mcp-servers, channels, contacts, audit-logs — con autoría de prompts/skills en la UI.

**Criterio de salida:** onboarding de un segundo cliente distinto al primero sin tocar código de aplicación.

> **El riesgo aquí es sobre-diseñar antes de tiempo.** Principio rector: construir la plataforma **a partir de la fricción real** de operar el agente, no anticipando todos los dominios. Si una abstracción no tiene dos ejemplos concretos (dos tools, dos clientes, dos flujos), todavía no es hora de generalizarla.

---

## Cómo medimos el avance

- **Calidad (cada PR):** CI verde — lint, tipos, tests, coverage ≥80%, secret scan.
- **Seguridad (pre-deploy):** evals de tool selection y de extracción sobre umbrales con datos.
- **Producción (post-deploy):** containment, tasa de escalación, accuracy de validación, costo por conversación resuelta, tiempo hasta resolución.
- **Plataforma (Fase 5+):** tiempo/costo de onboarding de un cliente nuevo.

## Regla de oro del roadmap

> Cada bug de producción se convierte en caso de eval antes de arreglarse. Cada fricción de operar el agente se convierte en candidato de plataforma antes de construirse. El roadmap es un mapa, no un contrato: la realidad de producción reordena las prioridades.
