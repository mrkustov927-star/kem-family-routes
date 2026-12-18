(function () {
  "use strict";

  const displayPhoto = url => window.KemCommunity?.imageUrl?.(url) || url;
  const route = window.KEM_ROUTE;
  const photos = window.KEM_PHOTOS || [];
  const routeGeometry = window.KEM_ROUTE_GEOMETRY || null;
  const routeDefinitions = window.KEM_ROUTES || [{ id: "main", title: "Большой маршрут по Кеми", description: "", pointIds: null }];
  const community = window.KemCommunity || null;
  const DEFAULT_POINT_IMAGE = "./assets/default-point-cover.jpg";

  function normalizeDefaultPointImage(value) {
    return !value || value === "./assets/icon.svg" ? DEFAULT_POINT_IMAGE : value;
  }
  const researchLibrary = window.KEM_RESEARCH_CARDS || { revision: "", cards: [] };
  const researchById = new Map((researchLibrary.cards || []).map(card => [card.id, card]));

  function applyCuratedPoint(point) {
    const curated = researchById.get(point.id);
    if (!curated) return point;
    return {
      ...point,
      title: curated.title || point.title,
      shortTitle: curated.shortTitle || point.shortTitle,
      image: curated.image || point.image,
      imageAlt: curated.imageAlt || point.imageAlt,
      duration: curated.duration || point.duration,
      coordinateNote: curated.coordinateNote || point.coordinateNote,
      intro: curated.intro,
      facts: curated.facts,
      show: curated.show,
      guideText: curated.guideText,
      familyQuestion: curated.familyQuestion,
      safety: curated.safety,
      sources: curated.sources,
      researchPeriod: curated.period,
      researchConfidence: curated.confidence,
      localCheck: curated.localCheck,
      researchRevision: researchLibrary.revision
    };
  }

  route.plannedPoints.forEach(point => {
    const curated = researchById.get(point.id);
    if (!curated) return;
    point.status = "ready";
    point.summary = curated.intro;
    point.researchRevision = researchLibrary.revision;
  });

  const staticPointsById = new Map(route.points.map(point => [point.id, point]));
  const guidedPoints = route.plannedPoints.map(planned => {
    const staticPoint = staticPointsById.get(planned.id);
    if (staticPoint) return applyCuratedPoint(staticPoint);
    const curated = researchById.get(planned.id);
    if (!curated) return null;
    return applyCuratedPoint({
      id: planned.id,
      number: planned.number,
      chapter: planned.chapter,
      title: planned.title,
      shortTitle: planned.title,
      coordinates: null,
      coordinateStatus: "needs-check",
      coordinateNote: "Координата берётся из общей карты. До полевой проверки используйте карточку как справочный материал.",
      duration: "6–8 минут",
      image: DEFAULT_POINT_IMAGE,
      imageAlt: `Точка маршрута «${planned.title}»`
    });
  }).filter(Boolean).sort((a, b) => a.number - b.number);
  const STORAGE_PROGRESS = "kem-route-progress-v1";
  const STORAGE_EDITS = "kem-route-edits-v1";
  const STORAGE_ROUTE_ISSUES = "kem-route-issues-v1";
  const STORAGE_PHOTO_DRAFTS = "kem-route-photo-drafts-v1";
  const STORAGE_PASSWORD_RESET_COOLDOWN = "kem-password-reset-cooldown-v1";
  const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
  const YANDEX_MAPS_API_KEY = "0eee433d-7b26-4439-94d2-6ee11f533686";
  const ROUTE_ISSUE_TYPES = {
    closed: "Проход закрыт",
    crossing: "Опасный переход",
    sidewalk: "Нет тротуара",
    geometry: "Линия идёт не по дороге",
    stop: "Нет безопасного места для группы",
    other: "Другое"
  };
  const state = {
    filter: "all",
    planFilter: "all",
    currentPointIndex: 0,
    activeRouteId: readSelectedRouteId(),
    sharedRouteRecords: [],
    allSharedWaypoints: [],
    routeSaving: false,
    completed: new Set(readStorage(progressStorageKey(readSelectedRouteId()), [])),
    edits: readStorage(STORAGE_EDITS, []),
    routeIssues: readStorage(STORAGE_ROUTE_ISSUES, []),
    photoDrafts: readStorage(STORAGE_PHOTO_DRAFTS, []),
    markers: new Map(),
    mapProvider: "yandex",
    map: null,
    routeLayer: null,
    photoLayer: null,
    routeIssueLayer: null,
    coordinateDraftLayer: null,
    coordinateMode: false,
    relocatingDraftId: null,
    relocatingSharedPointId: null,
    routeReviewMode: false,
    coordinateMarker: null,
    userMarker: null,
    accuracyCircle: null,
    routeCoordinates: [],
    routeEditMode: false,
    routeDraft: [],
    photosVisible: false,
    coordinatePreview: null,
    userLocation: null,
    userAccuracy: 0,
    yandexMap: null,
    yandexClasses: null,
    yandexObjects: [],
    yandexReady: false,
    yandexStatus: "idle",
    sharedPointRecords: [],
    sharedPhotos: [],
    sharedWaypoints: [],
    community: { available: false, authenticated: false, user: null, profile: null, schemaReady: false },
    workspaceRefreshTimer: null
  };

  const els = {
    routeSelect: document.querySelector("#routeSelect"),
    routeDescription: document.querySelector("#routeDescription"),
    routePointCount: document.querySelector("#routePointCount"),
    routeLineNote: document.querySelector("#routeLineNote"),
    routeOverview: document.querySelector("#routeOverview"),
    routeOverviewContent: document.querySelector("#routeOverviewContent"),
    map: document.querySelector("#map"),
    yandexMap: document.querySelector("#yandexMap"),
    mapPanel: document.querySelector(".map-panel"),
    pointsList: document.querySelector("#pointsList"),
    pointsPanel: document.querySelector("#pointsPanel"),
    chapterFilter: document.querySelector("#chapterFilter"),
    pointDialog: document.querySelector("#pointDialog"),
    pointDialogContent: document.querySelector("#pointDialogContent"),
    editDialog: document.querySelector("#editDialog"),
    editForm: document.querySelector("#editForm"),
    guidePanel: document.querySelector("#guidePanel"),
    guideContent: document.querySelector("#guideContent"),
    guideStep: document.querySelector("#guideStep"),
    progressText: document.querySelector("#progressText"),
    progressBar: document.querySelector("#progressBar"),
    planFilters: document.querySelector("#planFilters"),
    planGrid: document.querySelector("#planGrid"),
    routePlanTitle: document.querySelector("#routePlanTitle"),
    routePlanRouteName: document.querySelector("#routePlanRouteName"),
    readyCount: document.querySelector("#readyCount"),
    readyLabel: document.querySelector("#readyLabel"),
    readinessBar: document.querySelector("#readinessBar"),
    photoStrip: document.querySelector("#photoStrip"),
    photoDialog: document.querySelector("#photoDialog"),
    photoDialogContent: document.querySelector("#photoDialogContent"),
    photoUploadDialog: document.querySelector("#photoUploadDialog"),
    photoUploadForm: document.querySelector("#photoUploadForm"),
    photoPoint: document.querySelector("#photoPoint"),
    photoFile: document.querySelector("#photoFile"),
    photoUploadPreview: document.querySelector("#photoUploadPreview"),
    savePhotoButton: document.querySelector("#savePhotoButton"),
    coordinateDialog: document.querySelector("#coordinateDialog"),
    coordinateForm: document.querySelector("#coordinateForm"),
    coordinateNewPointLabel: document.querySelector("#coordinateNewPointLabel"),
    coordinateNewPointName: document.querySelector("#coordinateNewPointName"),
    draftPointDialog: document.querySelector("#draftPointDialog"),
    draftPointForm: document.querySelector("#draftPointForm"),
    draftPointEditId: document.querySelector("#draftPointEditId"),
    draftPointName: document.querySelector("#draftPointName"),
    draftPointNote: document.querySelector("#draftPointNote"),
    draftPointAuthor: document.querySelector("#draftPointAuthor"),
    draftPointLat: document.querySelector("#draftPointLat"),
    draftPointLng: document.querySelector("#draftPointLng"),
    routeIssueDialog: document.querySelector("#routeIssueDialog"),
    routeIssueForm: document.querySelector("#routeIssueForm"),
    routeIssueCount: document.querySelector("#routeIssueCount"),
    routeDistance: document.querySelector("#routeDistance"),
    routeWalkingTime: document.querySelector("#routeWalkingTime"),
    syncStatus: document.querySelector("#syncStatus"),
    accountButton: document.querySelector("#accountButton"),
    authDialog: document.querySelector("#authDialog"),
    authForm: document.querySelector("#authForm"),
    authSignedOut: document.querySelector("#authSignedOut"),
    authRecovery: document.querySelector("#authRecovery"),
    authSignedIn: document.querySelector("#authSignedIn"),
    sharedPointDialog: document.querySelector("#sharedPointDialog"),
    sharedPointForm: document.querySelector("#sharedPointForm"),
    sharedPointSaveButton: document.querySelector("#sharedPointSaveButton"),
    visualEditorDialog: document.querySelector("#visualEditorDialog"),
    visualEditorForm: document.querySelector("#visualEditorForm"),
    visualEditorImages: document.querySelector("#visualEditorImages"),
    visualEditorLinks: document.querySelector("#visualEditorLinks"),
    visualEditorError: document.querySelector("#visualEditorError"),
    visualEditorSave: document.querySelector("#visualEditorSave"),
    routeEditor: document.querySelector("#routeEditor"),
    routeEditorCount: document.querySelector("#routeEditorCount"),
    resetPasswordButton: document.querySelector("#resetPasswordButton"),
    passwordResetStatus: document.querySelector("#passwordResetStatus"),
    toast: document.querySelector("#toast")
  };

  function readStorage(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveProgress() {
    localStorage.setItem(progressStorageKey(state.activeRouteId), JSON.stringify([...state.completed]));
    updateProgress();
  }

  function updateProgress() {
    const points = selectedRoutePoints();
    const total = points.length;
    const done = points.filter(point => state.completed.has(point.id)).length;
    els.progressText.textContent = `${done} из ${total} точек`;
    els.progressBar.style.width = `${total ? (done / total) * 100 : 0}%`;
  }

  function readSelectedRouteId() {
    try { return localStorage.getItem("kem-selected-route-v1") || "main"; } catch (_) { return "main"; }
  }

  function progressStorageKey(routeId) {
    return routeId === "main" ? STORAGE_PROGRESS : STORAGE_PROGRESS + ":" + routeId;
  }

  function availableRoutes() {
    const definitions = new Map(routeDefinitions.map(item => [item.id, { ...item }]));
    state.sharedRouteRecords.forEach(record => {
      if (record.status === "archived") return;
      const existing = definitions.get(record.id);
      const stopIds = [...new Set(state.allSharedWaypoints.filter(item => item.route_id === record.id && item.point_id && item.kind === "stop").sort((a, b) => a.position - b.position).map(item => item.point_id))];
      definitions.set(record.id, {
        ...existing, id: record.id, title: record.title || existing?.title || "Маршрут",
        description: existing?.description || "Маршрут из общей карты.",
        pointIds: existing ? existing.pointIds : stopIds
      });
    });
    return [...definitions.values()];
  }

  function selectedRoute() {
    return availableRoutes().find(item => item.id === state.activeRouteId)
      || { id: state.activeRouteId, title: "Сохранённый маршрут", description: "Данные маршрута пока недоступны. Выберите другой вариант или дождитесь загрузки общей карты.", pointIds: [] };
  }

  function parseRouteRank(value, fallback) {
    const match = /^(-?\d+)\/(\d+)$/.exec(String(value || ""));
    if (match && match[1].length < 4096 && match[2].length < 4096 && BigInt(match[2]) > 0n) {
      return { n: BigInt(match[1]), d: BigInt(match[2]) };
    }
    return { n: BigInt(fallback), d: 1n };
  }

  function compareRouteRanks(a, b) {
    const difference = a.n * b.d - b.n * a.d;
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  }

  function orderedRouteEntries(routeId) {
    const definition = availableRoutes().find(item => item.id === routeId);
    if (!definition) return [];
    const byId = new Map(guidedPoints.map(point => [point.id, point]));
    const ids = Array.isArray(definition.pointIds) ? definition.pointIds : guidedPoints.map(point => point.id);
    const records = new Map(state.sharedPointRecords.map(record => [record.id, record]));
    return [...new Set(ids)].map((id, index) => ({
      point: byId.get(id), index,
      rank: parseRouteRank(records.get(id)?.content?.routeRanks?.[routeId], index + 1)
    })).filter(entry => entry.point).sort((a, b) => compareRouteRanks(a.rank, b.rank) || a.index - b.index);
  }

  function selectedRoutePoints() {
    return orderedRouteEntries(state.activeRouteId).map(entry => entry.point);
  }

  function prepareRouteMove(pointId, position, routeId) {
    const entries = orderedRouteEntries(routeId);
    const current = entries.findIndex(entry => entry.point.id === pointId);
    if (current < 0) throw new Error("Точка не входит в выбранный маршрут");
    if (!Number.isInteger(position) || position < 1 || position > entries.length) {
      throw new Error(`Укажите номер от 1 до ${entries.length}`);
    }
    if (current === position - 1) return null;
    entries.splice(current, 1);
    const before = entries[position - 2]?.rank;
    const after = entries[position - 1]?.rank;
    let rank;
    if (!before) rank = { n: after.n - after.d, d: after.d };
    else if (!after) rank = { n: before.n + before.d, d: before.d };
    else {
      if (compareRouteRanks(before, after) >= 0) throw new Error("Порядок точек изменился. Обновите страницу и повторите перемещение");
      rank = { n: before.n + after.n, d: before.d + after.d };
    }
    return { routeId, rank: `${rank.n}/${rank.d}` };
  }

  function pointIsOnSelectedRoute(pointId) {
    const definition = selectedRoute();
    return !Array.isArray(definition.pointIds) || definition.pointIds.includes(pointId);
  }

  function selectedRouteIssues() {
    return state.routeIssues.filter(issue => (issue.routeId || "main") === state.activeRouteId);
  }

  function selectedRouteGeometry() {
    if (state.activeRouteId !== "main") {
      const local = validRouteCoordinates(readStorage("kem-route-line-v1:" + state.activeRouteId, []));
      if (local.length >= 2) return local;
    }
    const saved = validRouteCoordinates(state.allSharedWaypoints.filter(item => item.route_id === state.activeRouteId).sort((a, b) => a.position - b.position).map(item => [item.latitude, item.longitude]));
    if (saved.length >= 2) return saved;
    return state.activeRouteId === "main" ? validRouteCoordinates(routeGeometry?.coordinates || []) : [];
  }

  function renderRouteChooser() {
    const choices = availableRoutes();
    const current = selectedRoute();
    if (!choices.some(item => item.id === current.id)) choices.push(current);
    els.routeSelect.innerHTML = choices.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)}</option>`).join("");
    els.routeSelect.value = state.activeRouteId;
    els.routeSelect.disabled = state.routeSaving;
    els.routeDescription.textContent = current.description;
    renderRouteOverview(current);
    const points = selectedRoutePoints();
    const unmapped = points.filter(point => !Array.isArray(point.coordinates)).length;
    els.routePointCount.textContent = `${points.length} ${russianPlural(points.length, "точка", "точки", "точек")}${unmapped ? ` · без координат: ${unmapped}` : ""}`;
    const isMain = state.activeRouteId === "main";
    els.routeLineNote.textContent = isMain
      ? "Основной маршрут использует общую сохранённую линию."
      : (state.routeCoordinates.length >= 2 ? "Линия выбранного маршрута показана на карте. Редакция линии сохраняется на этом устройстве." : "Линия ещё не проложена. Можно нарисовать её по улицам и сохранить на этом устройстве.");
    document.querySelector("#routeEditorTitle").textContent = current.title;
    document.querySelector("#routeSaveButton").textContent = state.routeSaving ? "Сохраняем…" : isMain ? "Сохранить для всех" : "Сохранить на устройстве";
    document.querySelector("#startTourButton").disabled = points.length === 0;
  }


  function renderRouteOverview(current) {
    const overview = current.overview;
    els.routeOverview.hidden = !overview;
    if (!overview) {
      els.routeOverview.open = false;
      els.routeOverviewContent.innerHTML = "";
      return;
    }
    const stopsById = new Map((overview.stops || []).map(stop => [stop.id, stop]));
    const stops = selectedRoutePoints().map(point => ({ point, stop: stopsById.get(point.id) })).filter(item => item.stop).map(({ point, stop }) => `<li><button class="route-overview__point" type="button" data-point-id="${escapeHtml(stop.id)}">${escapeHtml(pointLabel(point))}</button><p>${escapeHtml(stop.text)}</p>${routeStopSections(stop)}${stop.check ? `<details class="route-stop-check"><summary>Что ещё уточнить</summary><p>${escapeHtml(stop.check)}</p></details>` : ""}</li>`).join("");
    const additions = (overview.additions || []).map(item => {
      const url = safeExternalUrl(item.url);
      const title = item.pointId
        ? `<button class="route-overview__point" type="button" data-point-id="${escapeHtml(item.pointId)}">${escapeHtml(item.title)}</button>`
        : url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>` : `<strong>${escapeHtml(item.title)}</strong>`;
      return `<li>${title}<p>${escapeHtml(item.text)}</p></li>`;
    }).join("");
    const sources = (overview.sources || []).filter(item => safeExternalUrl(item.url)).map(item => `<li><a href="${escapeHtml(displayPhoto(safeExternalUrl(item.url)))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a></li>`).join("");
    els.routeOverviewContent.innerHTML = `
      <h3>${escapeHtml(overview.theme)}</h3>
      <p>${escapeHtml(overview.introduction)}</p>
      <h4>Остановки и темы рассказа</h4>
      <ol class="route-overview__stops">${stops}</ol>
      <h4>Что ещё можно включить</h4>
      <ul class="route-overview__additions">${additions}</ul>
      <p class="route-overview__field-note">${escapeHtml(overview.fieldNote)}</p>
      <h4>Источники</h4>
      <ul class="route-overview__sources">${sources}</ul>`;
  }


  function routeStopSections(stop) {
    return (stop.sections || []).map(section => {
      const sources = (section.sources || []).filter(source => safeExternalUrl(source.url)).map(source => `<li><a href="${escapeHtml(safeExternalUrl(source.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`).join("");
      return `<section class="route-stop-topic"><h4>${escapeHtml(section.title)}</h4>${(section.paragraphs || []).map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join("")}${sources ? `<ul class="source-list">${sources}</ul>` : ""}</section>`;
    }).join("");
  }

  function routeStopSupplement(pointId) {
    const stop = selectedRoute().overview?.stops?.find(item => item.id === pointId);
    if (!stop?.sections?.length) return "";
    return `<section class="route-stop-supplement" aria-label="Материалы выбранного маршрута"><h3>Темы этого маршрута</h3>${routeStopSections(stop)}</section>`;
  }

  function selectRoute(routeId) {
    if (state.routeSaving || state.routeEditMode) {
      els.routeSelect.value = state.activeRouteId;
      showToast("Сначала сохраните или закройте редактор линии маршрута");
      return false;
    }
    if (!availableRoutes().some(item => item.id === routeId)) return false;
    state.activeRouteId = routeId;
    state.currentPointIndex = 0;
    state.filter = "all";
    state.planFilter = "all";
    state.completed = new Set(readStorage(progressStorageKey(routeId), []));
    state.routeCoordinates = selectedRouteGeometry();
    try { localStorage.setItem("kem-selected-route-v1", routeId); } catch (_) {}
    if (state.coordinateMode) setCoordinateMode(false);
    if (state.routeReviewMode) setRouteReviewMode(false);
    refreshWorkspaceViews();
    renderRouteIssues();
    renderCoordinateDrafts();
    if (!els.guidePanel.hidden) renderGuide();
    fitWholeRoute();
    return true;
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => els.toast.classList.remove("is-visible"), 2600);
  }

  function setPasswordResetStatus(message = "", tone = "info") {
    els.passwordResetStatus.hidden = !message;
    els.passwordResetStatus.textContent = message;
    els.passwordResetStatus.dataset.tone = tone;
  }

  function passwordResetCooldownUntil() {
    const value = Number(localStorage.getItem(STORAGE_PASSWORD_RESET_COOLDOWN));
    return Number.isFinite(value) ? value : 0;
  }

  function updatePasswordResetCooldown() {
    window.clearTimeout(updatePasswordResetCooldown.timer);
    const seconds = Math.ceil((passwordResetCooldownUntil() - Date.now()) / 1000);
    if (seconds <= 0) {
      localStorage.removeItem(STORAGE_PASSWORD_RESET_COOLDOWN);
      els.resetPasswordButton.disabled = false;
      els.resetPasswordButton.textContent = "Забыли пароль?";
      return;
    }
    els.resetPasswordButton.disabled = true;
    els.resetPasswordButton.textContent = `Повторить через ${seconds} сек.`;
    updatePasswordResetCooldown.timer = window.setTimeout(updatePasswordResetCooldown, 1000);
  }

  function showMailRequestError(error, fallback) {
    if (error.code === "over_email_send_rate_limit") {
      localStorage.removeItem(STORAGE_PASSWORD_RESET_COOLDOWN);
      updatePasswordResetCooldown();
    } else if (/через минуту/i.test(error.message)) {
      startPasswordResetCooldown();
    }
    setPasswordResetStatus(error.message || fallback, "error");
  }

  function startPasswordResetCooldown() {
    localStorage.setItem(STORAGE_PASSWORD_RESET_COOLDOWN, String(Date.now() + PASSWORD_RESET_COOLDOWN_MS));
    updatePasswordResetCooldown();
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[character]);
  }

  function allPhotos() {
    const items = [...photos, ...state.sharedPhotos, ...state.photoDrafts];
    return [...new Map(items.map(photo => [photo.id, photo])).values()].map(photo => {
      // The early upload form attached this named street view to the cathedral.
      if (photo.pointId === "annunciation" && photo.title?.trim().toLocaleLowerCase("ru") === "крестовский проспект") {
        return { ...photo, pointId: "krestovsky-prospect" };
      }
      return photo;
    });
  }

  function pointLabel(point) {
    return String(point.shortTitle || point.short_title || point.title || "Точка маршрута");
  }

  function isPlaceholderCover(src) {
    return !src || /(?:^|\/)(?:icon\.svg|default-point-cover\.jpg)(?:[?#]|$)/i.test(src)
      || /\/assets\/illustrations\//i.test(src);
  }

  function pointCover(point) {
    const gallery = allPhotos();
    const fromPhoto = photo => ({
      src: photo.src, alt: photo.alt || photo.title, caption: photo.caption || photo.title,
      credit: `Автор: ${photo.author || "Не указан"}`, source: photo.source || "", photoId: photo.id
    });
    if (!isPlaceholderCover(point.coverImage)) {
      const photo = gallery.find(photo => photo.src === point.coverImage);
      return photo ? fromPhoto(photo) : { src: point.coverImage, alt: point.imageAlt || point.title };
    }
    const candidates = gallery.filter(photo => photo.autoCover !== false && !isPlaceholderCover(photo.src)
      && (photo.pointId === point.id || photo.relatedPointIds?.includes(point.id)));
    candidates.sort((a, b) =>
      Number(a.pointId !== point.id) - Number(b.pointId !== point.id)
      || Number(Boolean(a.isDraft)) - Number(Boolean(b.isDraft))
      || (b.coverPriority || 0) - (a.coverPriority || 0));
    if (candidates.length) return fromPhoto(candidates[0]);
    const images = pointVisualEvidence(point.id).images;
    const evidence = Array.isArray(images) ? images.filter(image => image && typeof image === "object") : [];
    if (!isPlaceholderCover(point.image)) {
      const photo = gallery.find(photo => photo.src === point.image && photo.autoCover !== false);
      if (photo) return fromPhoto(photo);
      const image = evidence.find(image => image.url === point.image);
      return { src: point.image, alt: point.imageAlt || point.title, caption: image?.caption,
        credit: image?.credit, source: image?.source };
    }
    const image = evidence.find(image => !isPlaceholderCover(image.url));
    return image ? { src: image.url, alt: image.alt || image.caption || point.title,
      caption: image.caption, credit: image.credit, source: image.source } : null;
  }

  function pointCoverMarkup(point, mode, actions = "") {
    const cover = pointCover(point);
    const className = mode === "guide" ? "guide-visual" : "dialog-visual";
    const caption = cover && [cover.caption, cover.credit].filter(Boolean).map(escapeHtml).join(" · ");
    const source = cover?.source ? (/^https?:\/\//i.test(cover.source) && safeExternalUrl(cover.source)
      ? `<a href="${escapeHtml(safeExternalUrl(cover.source))}" target="_blank" rel="noopener noreferrer">Источник изображения</a>`
      : escapeHtml(cover.source)) : "";
    const galleryLink = cover?.photoId ? `<button class="text-button" type="button" data-photo-id="${escapeHtml(cover.photoId)}">Открыть в галерее</button>` : "";
    return `<div class="point-cover"><div class="${className}${point.coverImage && mode !== "guide" ? " dialog-visual--custom" : ""}">${cover ? `<img class="point-cover-image" src="${escapeHtml(displayPhoto(cover.src))}" alt="${escapeHtml(cover.alt)}">` : ""}<p class="point-cover-empty"${cover ? " hidden" : ""}>${cover ? "Фотография временно недоступна." : "Фотография этой точки пока не добавлена."}</p>${actions}</div>${caption || source || galleryLink ? `<p class="point-cover-caption">${[caption, source, galleryLink].filter(Boolean).join(" · ")}</p>` : ""}</div>`;
  }

  function bindPointCoverFallbacks(container) {
    container.querySelectorAll(".point-cover-image").forEach(image => {
      const showMissing = () => {
        image.hidden = true;
        const notice = image.parentElement.querySelector(".point-cover-empty");
        if (notice) notice.hidden = false;
      };
      image.addEventListener("error", showMissing, { once: true });
      if (image.complete && !image.naturalWidth) showMissing();
    });
  }

  function userRole() {
    return state.community?.profile?.role || "participant";
  }

  function canDeleteSharedPhoto(photo) {
    return Boolean(photo?.isShared && userIsAuthenticated() &&
      (photo.createdBy === state.community?.user?.id || ["moderator", "admin"].includes(userRole())));
  }

  function canDeleteSharedPoint() {
    return userIsAuthenticated() && userRole() === "admin";
  }

  function pointDisplayNumber(point) {
    const index = selectedRoutePoints().findIndex(item => item.id === point.id);
    return index >= 0 ? index + 1 : "—";
  }

  function pointEditorChoices() {
    const selected = selectedRoutePoints();
    const ids = new Set(selected.map(point => point.id));
    return [...selected, ...route.plannedPoints.filter(point => !ids.has(point.id))];
  }

  function pointChoiceLabel(point) {
    const number = pointDisplayNumber(point);
    return number === "—" ? `${point.title} — вне выбранного маршрута` : `${number}. ${point.title}`;
  }

  function namedPointMarkerHtml(title, order = "+", variant = "shared") {
    return `<div class="custom-point-marker custom-point-marker--${escapeHtml(variant)}"><span class="custom-point-marker__label">${escapeHtml(title || "Новая точка")}</span><span class="custom-point-marker__pin"><i>${escapeHtml(order || "+")}</i></span></div>`;
  }

  function sharedPointMarkerHtml(record) {
    return namedPointMarkerHtml(record.short_title || record.title, pointDisplayNumber(record), "shared");
  }

  function guidedPointMarkerHtml(point, needsCheck = false) {
    return namedPointMarkerHtml(pointLabel(point), pointDisplayNumber(point), needsCheck ? "check" : "route");
  }

  function photoPointDetails(pointId) {
    const guided = guidedPoints.find(point => point.id === pointId);
    if (guided) return { id: guided.id, title: guided.title, number: pointDisplayNumber(guided), coordinates: guided.coordinates };
    const planned = route.plannedPoints.find(point => point.id === pointId);
    const shared = state.sharedPointRecords.find(point => point.id === pointId);
    const draft = state.edits.find(edit => edit.field === "new-point" && edit.pointId === pointId);
    if (draft) return { id: draft.pointId, title: draft.pointName, number: "+", coordinates: draft.coordinates };
    if (shared) return {
      id: shared.id,
      title: shared.title,
      number: pointDisplayNumber(shared),
      coordinates: Number.isFinite(shared.latitude) && Number.isFinite(shared.longitude) ? [shared.latitude, shared.longitude] : null
    };
    if (planned) return { id: planned.id, title: planned.title, number: planned.number, coordinates: null };
    return null;
  }

  function setSyncStatus(status, label, detail = "") {
    els.syncStatus.dataset.state = status;
    els.syncStatus.querySelector("span").textContent = label;
    els.syncStatus.dataset.message = detail || label;
    els.syncStatus.title = detail ? `${label}: ${detail}` : label;
  }

  function userIsAuthenticated() {
    return Boolean(state.community?.authenticated);
  }

  function restrictedEditing() {
    // Missing profile data must not expose editor controls during sign-in.
    return userIsAuthenticated() && state.community.profile?.kem_editable_point_ids !== null;
  }

  function canEditCard(pointId) {
    return !restrictedEditing() || state.community.profile?.kem_editable_point_ids?.includes(pointId) === true;
  }

  function requireParticipant(message = "Для общей правки войдите как участник") {
    if (userIsAuthenticated()) return true;
    showToast(message);
    renderAuthState();
    els.authDialog.showModal();
    return false;
  }

  function curatedContentPayload(curated) {
    if (!curated) return {};
    return {
      researchRevision: researchLibrary.revision,
      intro: curated.intro,
      facts: curated.facts,
      show: curated.show,
      guideText: curated.guideText,
      familyQuestion: curated.familyQuestion,
      safety: curated.safety,
      sources: curated.sources,
      ...(curated.visualEvidence ? { visualEvidence: curated.visualEvidence } : {})
    };
  }

  function pointSeedRecords() {
    return route.plannedPoints.map(planned => {
      const detail = guidedPoints.find(point => point.id === planned.id);
      const curated = researchById.get(planned.id);
      return {
        id: planned.id,
        route_order: planned.number,
        chapter: planned.chapter,
        title: detail?.title || curated?.title || planned.title,
        short_title: detail?.shortTitle || planned.title,
        latitude: detail?.coordinates?.[0] ?? null,
        longitude: detail?.coordinates?.[1] ?? null,
        coordinate_status: detail?.coordinateStatus || "needs-check",
        status: detail || curated ? "published" : "research",
        content: detail ? {
          duration: detail.duration,
          coordinateNote: detail.coordinateNote,
          image: normalizeDefaultPointImage(detail.defaultImage || detail.image),
          imageAlt: detail.defaultImageAlt || detail.imageAlt,
          coverImage: detail.coverImage || "",
          coverStoragePath: detail.coverStoragePath || "",
          ...curatedContentPayload(curated),
          intro: detail.intro,
          facts: detail.facts,
          show: detail.show,
          guideText: detail.guideText,
          familyQuestion: detail.familyQuestion,
          safety: detail.safety,
          sources: detail.sources
        } : curatedContentPayload(curated)
      };
    });
  }

  function sharedPointToDisplay(record) {
    const existing = guidedPoints.find(point => point.id === record.id);
    const curated = researchById.get(record.id);
    const content = record.content || {};
    const remoteIsCurrent = !curated || content.researchRevision === researchLibrary.revision;
    const hasContentField = field => Object.prototype.hasOwnProperty.call(content, field);
    const textValue = (field, fallback) => {
      if (remoteIsCurrent && hasContentField(field)) return String(content[field] ?? "");
      if (curated && curated[field] !== undefined) return curated[field];
      if (hasContentField(field)) return String(content[field] ?? "");
      return existing?.[field] ?? fallback;
    };
    const listValue = (field, fallback = []) => {
      if (remoteIsCurrent && Array.isArray(content[field])) return content[field];
      if (curated && Array.isArray(curated[field])) return curated[field];
      if (Array.isArray(content[field])) return content[field];
      return Array.isArray(existing?.[field]) ? existing[field] : fallback;
    };
    const hasCoordinates = Number.isFinite(record.latitude) && Number.isFinite(record.longitude);
    const defaultImage = normalizeDefaultPointImage(content.image || existing?.defaultImage || existing?.image || "");
    const defaultImageAlt = content.imageAlt || existing?.defaultImageAlt || existing?.imageAlt || "Точка экскурсионного маршрута";
    const display = {
      id: record.id,
      number: record.route_order ?? existing?.number ?? "+",
      chapter: record.chapter || existing?.chapter || curated?.chapter || "railway",
      title: record.title || existing?.title || curated?.title || "Новая точка",
      shortTitle: Object.prototype.hasOwnProperty.call(record, "short_title")
        ? record.short_title || record.title : existing?.shortTitle || record.title,
      coordinates: hasCoordinates ? [record.latitude, record.longitude] : existing?.coordinates || null,
      coordinateStatus: record.coordinate_status || existing?.coordinateStatus || "needs-check",
      coordinateNote: content.coordinateNote || existing?.coordinateNote || "Координату и место остановки нужно проверить.",
      duration: content.duration || existing?.duration || "6–8 минут",
      image: content.coverImage || defaultImage,
      imageAlt: content.coverImageAlt || defaultImageAlt,
      defaultImage,
      defaultImageAlt,
      coverImage: content.coverImage || "",
      coverStoragePath: content.coverStoragePath || "",
      intro: textValue("intro", "Материал по этой точке собирается участниками проекта."),
      facts: listValue("facts"),
      show: textValue("show", "Уточните место показа на местности."),
      guideText: textValue("guideText", "Добавьте текст экскурсии с фактами, датами и ссылками на источники."),
      familyQuestion: textValue("familyQuestion", "Что в этом месте кажется вам самым важным?"),
      safety: textValue("safety", "Выберите безопасное место остановки группы."),
      sources: listValue("sources"),
      researchPeriod: curated?.period || "",
      researchConfidence: curated?.confidence || "",
      localCheck: textValue("localCheck", ""),
      researchRevision: curated ? researchLibrary.revision : content.researchRevision || "",
      sharedStatus: record.status,
      createdBy: record.created_by,
      isShared: true
    };
    // Apply editorial updates only to the exact previous text, preserving participants' edits.
    if (curated?.previousGuideText && display.guideText === curated.previousGuideText) {
      display.guideText = curated.guideText;
    }
    // Correct only the specific previously recorded phrases; later user edits take precedence.
    if (record.id === "pomor-house") {
      display.facts = display.facts.map(fact => fact === "В 2020 году дом передан музею «Поморье» и стал музейным объектом «Дом помора»."
        ? "Национальный музей Карелии сообщает, что здание появилось у музея в 2020 году; «Культура.РФ» указывает 2021 год передачи в оперативное управление. Документы следует сверить." : fact);
      display.guideText = display.guideText.replace("В 2020 году здание передали музею; сегодня это «Дом помора»", "Национальный музей Карелии сообщает, что здание появилось у музея в 2020 году; «Культура.РФ» указывает 2021 год передачи в оперативное управление. Документы следует сверить. Сегодня это «Дом помора»");
      if (!display.sources.some(source => source.url === "https://www.culture.ru/institutes/83615/dom-pomora")) display.sources = [...display.sources, { title: "Культура.РФ: Дом помора", url: "https://www.culture.ru/institutes/83615/dom-pomora" }];
    }
    if (record.id === "new-school") display.sources = display.sources.map(source => source.url === "https://gov10.ru/news/02-09-2024-artur-parfenchikov-otkryl-novuyu-shkolu-v-kemi/" ? { ...source, url: source.url + "?special_version=Y" } : source);
    if (record.id === "library-lenin") {
      display.facts = display.facts.map(fact => fact === "В центре Кеми установлен бюст Владимира Ленина." ? "В центре Кеми установлен памятник Владимиру Ленину." : fact);
      display.show = display.show.replace("Показать бюст", "Показать памятник");
      display.coordinateNote = display.coordinateNote.replace("Координата бюста", "Координата памятника");
    }
    if (record.id === "minin") display.facts = display.facts.map(fact => fact === "По данным картографического справочника, бронзовый памятник был установлен в 1960 году." ? "Местный краеведческий источник относит открытие к ноябрю 1960 года, а региональный перечень датирует памятник 1961 годом. Причину расхождения необходимо уточнить." : fact);
    if (record.id === "research-20261101-pavlov-house") display.guideText = display.guideText.replace("дом В. С. Павлова", "дом С. И. Павлова");
    return display;
  }

  function applySharedWorkspace(workspace) {
    const currentPointId = selectedRoutePoints()[state.currentPointIndex]?.id;
    const workspacePoints = workspace.points || [];
    const archivedPointIds = new Set(workspacePoints.filter(point => point.status === "archived").map(point => point.id));
    state.sharedPointRecords = workspacePoints.filter(point => point.status !== "archived");
    if (archivedPointIds.size) {
      for (let index = route.plannedPoints.length - 1; index >= 0; index -= 1) {
        if (archivedPointIds.has(route.plannedPoints[index].id)) route.plannedPoints.splice(index, 1);
      }
      for (let index = guidedPoints.length - 1; index >= 0; index -= 1) {
        if (archivedPointIds.has(guidedPoints[index].id)) guidedPoints.splice(index, 1);
      }
    }
    state.sharedPhotos = (workspace.photos || []).map(photo => ({
      id: photo.id,
      pointId: photo.point_id,
      pointNumber: photoPointDetails(photo.point_id)?.number || "+",
      title: photo.title,
      src: photo.publicUrl,
      alt: photo.title,
      date: photo.shot_date || "Дата уточняется",
      caption: photo.caption,
      author: photo.author || "Автор уточняется",
      source: photo.source || "Материал участника",
      rightsStatus: photo.rights_status || "Ожидает редакторской проверки",
      status: photo.status,
      isDraft: photo.status !== "published",
      storagePath: photo.storage_path,
      createdBy: photo.created_by,
      isShared: true
    }));

    state.sharedPointRecords.forEach(record => {
      const display = sharedPointToDisplay(record);
      const planned = route.plannedPoints.find(point => point.id === record.id);
      const curated = researchById.get(record.id);
      const plannedData = {
        number: display.number,
        id: display.id,
        title: display.title,
        chapter: display.chapter,
        status: curated || record.status === "published" ? "ready" : "research",
        summary: curated?.intro || display.intro || ""
      };
      if (planned) Object.assign(planned, plannedData);
      else route.plannedPoints.push(plannedData);
      const guided = guidedPoints.find(point => point.id === record.id);
      if (guided) Object.assign(guided, display);
      else guidedPoints.push(display);
    });
    route.plannedPoints.sort((a, b) => Number(a.number || 9999) - Number(b.number || 9999));
    guidedPoints.sort((a, b) => Number(a.number || 9999) - Number(b.number || 9999));

    state.sharedRouteRecords = workspace.routes || [];
    state.allSharedWaypoints = (workspace.waypoints || []).map(item => ({ ...item, route_id: item.route_id || "main" }));
    state.sharedWaypoints = state.allSharedWaypoints.filter(item => item.route_id === "main").sort((a, b) => a.position - b.position).map(item => [item.latitude, item.longitude]);
    if (!availableRoutes().some(item => item.id === state.activeRouteId)) {
      state.activeRouteId = "main";
      state.completed = new Set(readStorage(STORAGE_PROGRESS, []));
    }
    state.routeCoordinates = selectedRouteGeometry();
    state.currentPointIndex = Math.max(0, selectedRoutePoints().findIndex(point => point.id === currentPointId));
    updateRouteSummary();
    refreshWorkspaceViews();
    renderRouteIssues();
    if (!els.guidePanel.hidden) renderGuide();
  }

  function savePhotoDrafts() {
    try {
      localStorage.setItem(STORAGE_PHOTO_DRAFTS, JSON.stringify(state.photoDrafts));
      return true;
    } catch (_) {
      return false;
    }
  }

  function validRouteCoordinates(coordinates) {
    return (Array.isArray(coordinates) ? coordinates : []).filter(coordinate =>
      Array.isArray(coordinate)
      && coordinate.length >= 2
      && Number.isFinite(Number(coordinate[0]))
      && Number.isFinite(Number(coordinate[1]))
    ).map(coordinate => [Number(coordinate[0]), Number(coordinate[1])]);
  }

  function activeRouteLine() {
    if (state.routeEditMode) return validRouteCoordinates(state.routeDraft);
    const savedRoute = validRouteCoordinates(state.routeCoordinates);
    if (savedRoute.length >= 2) return savedRoute;
    if (state.activeRouteId !== "main") return [];
    return selectedRoutePoints().filter(point => Array.isArray(point.coordinates)).map(point => point.coordinates);
  }

  function routeLengthMeters(coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) return 0;
    return coordinates.slice(1).reduce((total, coordinate, index) => total + distanceMeters(coordinates[index], coordinate), 0);
  }

  function updateRouteSummary() {
    const line = activeRouteLine();
    const distance = routeLengthMeters(line);
    if (!distance) {
      els.routeDistance.textContent = "маршрут";
      els.routeWalkingTime.textContent = "линия ещё не проложена";
      return;
    }
    const distanceKm = distance / 1000;
    const minutes = Math.max(1, Math.round(distance / 80));
    els.routeDistance.textContent = `${distanceKm.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} км`;
    els.routeWalkingTime.textContent = `≈ ${minutes} мин пешком`;
  }

  function refreshWorkspaceViews() {
    renderRouteChooser();
    renderFilters();
    renderPoints();
    renderPlanFilters();
    renderPlan();
    renderPhotos();
    photoPointOptions();
    renderCoordinatePointOptions();
    updateProgress();
    redrawLeafletRoute();
    renderPhotoLayer();
    renderYandexObjects();
  }

  function initMap() {
    state.routeCoordinates = selectedRouteGeometry();

    updateRouteSummary();

    initLeafletMap();
    setMapProvider("yandex");
    initYandexMap().catch(error => {
      console.error("Yandex Maps failed to initialize", error);
      state.yandexStatus = "failed";
      setMapProvider("osm");
      showToast("Яндекс Карта недоступна — включена резервная карта");
    });
  }

  function loadYandexApi() {
    if (window.ymaps3) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = window.setTimeout(() => reject(new Error("Yandex Maps loading timeout")), 8000);
      script.src = `https://api-maps.yandex.ru/v3/?apikey=${encodeURIComponent(YANDEX_MAPS_API_KEY)}&lang=ru_RU`;
      script.async = true;
      script.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      script.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Yandex Maps script failed to load"));
      };
      document.head.appendChild(script);
    });
  }

  async function initYandexMap() {
    state.yandexStatus = "loading";
    els.mapPanel.classList.add("is-map-loading");
    await loadYandexApi();
    if (!window.ymaps3?.ready) throw new Error("Yandex Maps API is unavailable");
    await Promise.race([
      window.ymaps3.ready,
      new Promise((_, reject) => window.setTimeout(() => reject(new Error("Yandex Maps readiness timeout")), 8000))
    ]);
    const { YMap, YMapDefaultSchemeLayer, YMapDefaultFeaturesLayer, YMapFeature, YMapMarker, YMapListener } = window.ymaps3;
    state.yandexClasses = { YMapFeature, YMapMarker };
    state.yandexMap = new YMap(els.yandexMap, {
      location: { center: [34.594, 64.953], zoom: 14 },
      showScaleInCopyrights: true
    }, [
      new YMapDefaultSchemeLayer({}),
      new YMapDefaultFeaturesLayer({})
    ]);
    state.yandexMap.addChild(new YMapListener({
      onClick: (_object, event) => {
        const latlng = { lat: event.coordinates[1], lng: event.coordinates[0] };
        if (state.routeEditMode) addRouteNode(latlng);
        else if (state.routeReviewMode) captureRouteIssue(latlng);
        else if (state.coordinateMode) captureCoordinate(latlng);
      }
    }));
    state.yandexReady = true;
    state.yandexStatus = "ready";
    renderYandexObjects();
    els.mapPanel.classList.remove("is-map-loading");
    if (state.mapProvider === "yandex") fitYandexRoute();
  }

  function initLeafletMap() {
    if (!window.L) {
      els.map.innerHTML = '<div style="padding:32px">Карта не загрузилась. Проверьте подключение к интернету.</div>';
      return;
    }

    state.map = L.map("map", {
      zoomControl: true,
      scrollWheelZoom: true,
      touchZoom: true,
      doubleClickZoom: true,
      dragging: true,
      keyboard: true,
      zoomSnap: .5,
      zoomDelta: .5,
      wheelPxPerZoomLevel: 100
    }).setView([64.953, 34.594], 14);
    const tileOptions = {
      maxZoom: 20,
      keepBuffer: 6,
      updateWhenIdle: false,
      updateWhenZooming: true,
      crossOrigin: true
    };
    const cartoAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
    const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
    const streetMap = L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      ...tileOptions,
      subdomains: "abcd",
      attribution: cartoAttribution
    }).addTo(state.map);
    const quietMap = L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      ...tileOptions,
      subdomains: "abcd",
      attribution: cartoAttribution
    });
    const osmMap = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      ...tileOptions,
      maxZoom: 19,
      subdomains: "abc",
      attribution: osmAttribution
    });

    [streetMap, quietMap, osmMap].forEach(layer => {
      layer.on("loading", () => state.mapProvider === "osm" && els.mapPanel.classList.add("is-map-loading"));
      layer.on("load", () => state.mapProvider === "osm" && els.mapPanel.classList.remove("is-map-loading"));
      layer.on("tileerror", event => {
        const tile = event.tile;
        if (!tile || tile.dataset.retryAttempted === "true") return;
        const source = event.url || tile.currentSrc || tile.src;
        if (!source) return;
        tile.dataset.retryAttempted = "true";
        window.setTimeout(() => {
          const separator = source.includes("?") ? "&" : "?";
          tile.src = `${source}${separator}retry=1`;
        }, 350);
      });
    });

    state.routeLayer = L.layerGroup().addTo(state.map);
    redrawLeafletRoute();

    state.photoLayer = L.layerGroup();
    renderPhotoLayer();

    state.routeIssueLayer = L.layerGroup().addTo(state.map);
    renderRouteIssues();
    state.coordinateDraftLayer = L.layerGroup().addTo(state.map);
    renderCoordinateDrafts();

    const routeLine = state.routeCoordinates;
    if (routeLine.length) state.map.fitBounds(L.latLngBounds(routeLine), { padding: [45, 45] });

    L.control.layers(
      { "Современная карта": streetMap, "Спокойная схема": quietMap, "OpenStreetMap": osmMap },
      { "Маршрут экскурсии": state.routeLayer, "Фотографии точек": state.photoLayer, "Новые точки и координаты": state.coordinateDraftLayer, "Полевые замечания": state.routeIssueLayer },
      { position: "bottomright", collapsed: true }
    ).addTo(state.map);
    state.map.on("overlayadd overlayremove", event => {
      if (event.layer !== state.photoLayer) return;
      const visible = state.map.hasLayer(state.photoLayer);
      state.photosVisible = visible;
      document.querySelector("#photosButton").classList.toggle("is-active", visible);
      document.querySelector("#photosButton").setAttribute("aria-pressed", String(visible));
      renderYandexObjects();
    });
    state.map.on("click", event => {
      if (state.routeEditMode) addRouteNode(event.latlng);
      else if (state.routeReviewMode) captureRouteIssue(event.latlng);
      else if (state.coordinateMode) captureCoordinate(event.latlng);
    });
  }

  function redrawLeafletRoute() {
    if (!state.routeLayer || !window.L) return;
    state.routeLayer.clearLayers();
    state.markers.clear();
    const routeLine = activeRouteLine();
    if (routeLine.length >= 2) {
      L.polyline(routeLine, { color: "#ffffff", weight: 13, opacity: 1, lineJoin: "round", lineCap: "round", interactive: false }).addTo(state.routeLayer);
      L.polyline(routeLine, { color: "#ff0000", weight: 7, opacity: 1, lineJoin: "round", lineCap: "round", interactive: false }).addTo(state.routeLayer);
    }

    selectedRoutePoints().filter(point => Array.isArray(point.coordinates)).forEach(point => {
      const needsCheck = point.coordinateStatus === "needs-check";
      const pointNumber = pointDisplayNumber(point);
      const marker = L.marker(point.coordinates, {
        icon: L.divIcon({
          className: "",
          html: guidedPointMarkerHtml(point, needsCheck),
          iconSize: [220, 64],
          iconAnchor: [110, 60],
          popupAnchor: [0, -58]
        })
      }).addTo(state.routeLayer);
      marker.bindPopup(`<strong>${escapeHtml(pointLabel(point))}</strong><br><small>${needsCheck ? "Координату проверить" : "Координата проверена"}</small><br><button class="popup-button" onclick="window.openKemPoint('${point.id}')">Открыть подсказку →</button>`);
      marker.on("click", () => highlightPoint(point.id));
      state.markers.set(point.id, marker);
    });

    state.sharedPointRecords.forEach(record => {
      if (!pointIsOnSelectedRoute(record.id) || guidedPoints.some(point => point.id === record.id) || !Number.isFinite(record.latitude) || !Number.isFinite(record.longitude)) return;
      const marker = L.marker([record.latitude, record.longitude], {
        icon: L.divIcon({
          className: "",
          html: sharedPointMarkerHtml(record),
          iconSize: [220, 64],
          iconAnchor: [110, 60],
          popupAnchor: [0, -58]
        })
      }).addTo(state.routeLayer);
      marker.bindPopup(`<strong>${escapeHtml(record.title)}</strong><br><small>Общая точка проекта</small><br><button class="popup-button" onclick="window.${canEditCard(record.id) ? "openKemSharedPoint" : "openKemPoint"}('${record.id}')">${canEditCard(record.id) ? "Редактировать" : "Открыть карточку"} →</button>`);
    });

    if (state.routeEditMode) {
      state.routeDraft.forEach((coordinate, index) => {
        L.marker(coordinate, {
          icon: L.divIcon({ className: "", html: `<div class="route-node-marker">${index + 1}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
          interactive: false
        }).addTo(state.routeLayer);
      });
    }
  }

  function renderPhotoLayer() {
    if (!state.photoLayer || !window.L) return;
    state.photoLayer.clearLayers();
    allPhotos().forEach(photo => {
      const point = photoPointDetails(photo.pointId);
      if (!point?.coordinates || !pointIsOnSelectedRoute(photo.pointId)) return;
      const marker = L.marker(point.coordinates, {
        icon: L.divIcon({
          className: "",
          html: `<div class="photo-map-marker${photo.isDraft ? " photo-map-marker--draft" : ""}" style="background-image:url('${displayPhoto(photo.src)}')"><span>${escapeHtml(photoPointDetails(photo.pointId)?.number ?? "—")}</span></div>`,
          iconSize: [54, 54],
          iconAnchor: [27, 27],
          popupAnchor: [0, -29]
        })
      });
      marker.bindPopup(`<strong>${escapeHtml(photo.title)}</strong><br><small>${escapeHtml(photo.date || "Дата уточняется")}${photo.isDraft ? " · черновик" : ""}</small><br><button class="popup-button" onclick="window.openKemPhoto('${photo.id}')">Открыть фотографию →</button>`);
      marker.addTo(state.photoLayer);
    });
  }

  function toYandexCoordinates(coordinates) {
    return [coordinates[1], coordinates[0]];
  }

  function clearYandexObjects() {
    if (!state.yandexMap) return;
    state.yandexObjects.forEach(object => state.yandexMap.removeChild(object));
    state.yandexObjects = [];
  }

  function addYandexObject(object) {
    state.yandexMap.addChild(object);
    state.yandexObjects.push(object);
  }

  function addYandexMarker(coordinates, html, label, onClick, centered = false) {
    const host = document.createElement("button");
    host.type = "button";
    host.className = `yandex-marker-host${centered ? " yandex-marker-host--center" : ""}`;
    host.setAttribute("aria-label", label);
    host.title = label;
    host.innerHTML = html;
    host.addEventListener("click", event => {
      event.stopPropagation();
      onClick?.();
    });
    addYandexObject(new state.yandexClasses.YMapMarker({ coordinates: toYandexCoordinates(coordinates) }, host));
  }

  function renderYandexObjects() {
    if (!state.yandexReady || !state.yandexMap || !state.yandexClasses) return;
    clearYandexObjects();
    const routeLine = activeRouteLine().map(toYandexCoordinates);
    if (routeLine.length >= 2) {
      addYandexObject(new state.yandexClasses.YMapFeature({
        id: "kem-route-line",
        geometry: { type: "LineString", coordinates: routeLine },
        style: {
          stroke: [{ color: "#ff0000", width: 8, opacity: 1 }]
        }
      }));
    }

    selectedRoutePoints().forEach(point => {
      if (!Array.isArray(point.coordinates)) return;
      const needsCheck = point.coordinateStatus === "needs-check";
      const pointNumber = pointDisplayNumber(point);
      addYandexMarker(
        point.coordinates,
        guidedPointMarkerHtml(point, needsCheck),
        `${pointNumber}. ${pointLabel(point)}`,
        () => openPoint(point.id)
      );
    });

    state.sharedPointRecords.forEach(record => {
      if (!pointIsOnSelectedRoute(record.id) || guidedPoints.some(point => point.id === record.id) || !Number.isFinite(record.latitude) || !Number.isFinite(record.longitude)) return;
      addYandexMarker(
        [record.latitude, record.longitude],
        sharedPointMarkerHtml(record),
        record.short_title || record.title,
        () => canEditCard(record.id) ? openSharedPointEditor(record.id) : openPoint(record.id)
      );
    });

    if (state.routeEditMode) {
      state.routeDraft.forEach((coordinate, index) => addYandexMarker(
        coordinate,
        `<div class="route-node-marker">${index + 1}</div>`,
        `Узел маршрута ${index + 1}`,
        null,
        true
      ));
    }

    if (state.photosVisible) {
      allPhotos().forEach(photo => {
        const point = photoPointDetails(photo.pointId);
        if (!point?.coordinates || !pointIsOnSelectedRoute(photo.pointId)) return;
        addYandexMarker(
          point.coordinates,
          `<div class="photo-map-marker${photo.isDraft ? " photo-map-marker--draft" : ""}" style="background-image:url('${displayPhoto(photo.src)}')"><span>${escapeHtml(photoPointDetails(photo.pointId)?.number ?? "—")}</span></div>`,
          `Фотография: ${photo.title}`,
          () => openPhoto(photo.id),
          true
        );
      });
    }

    selectedRouteIssues().forEach(issue => {
      if (!Array.isArray(issue.coordinates) || issue.coordinates.length !== 2) return;
      const typeLabel = ROUTE_ISSUE_TYPES[issue.type] || ROUTE_ISSUE_TYPES.other;
      addYandexMarker(
        issue.coordinates,
        '<div class="route-issue-marker"><span>!</span></div>',
        `${typeLabel}: ${issue.detail || "без комментария"}`,
        () => {
          if (window.confirm(`${typeLabel}\n${issue.detail || "Без комментария"}\n\nУдалить замечание?`)) deleteRouteIssue(issue.id);
        }
      );
    });

    state.edits.filter(edit => ["coordinate", "new-point"].includes(edit.field) && Array.isArray(edit.coordinates) && pointIsOnSelectedRoute(edit.pointId)).forEach(edit => {
      const isNewPoint = edit.field === "new-point";
      addYandexMarker(
        edit.coordinates,
        isNewPoint
          ? namedPointMarkerHtml(edit.pointName)
          : '<div class="coordinate-draft-marker"><span>✓</span></div>',
        `${edit.pointName}: ${isNewPoint ? "новая точка" : "уточнение координаты"}`,
        () => {
          if (isNewPoint) openDraftPoint(edit.id);
          else if (window.confirm(`Удалить уточнение «${edit.pointName}»?`)) deleteCoordinateDraft(edit.id);
        }
      );
    });

    if (state.coordinatePreview) {
      addYandexMarker(state.coordinatePreview, '<div class="coordinate-marker">＋</div>', "Выбранная координата", null, true);
    }
    if (state.userLocation) {
      addYandexMarker(state.userLocation, '<div class="user-marker"></div>', "Вы находитесь здесь", null, true);
    }
  }

  function fitYandexRoute() {
    const drawn = activeRouteLine();
    const line = drawn.length ? drawn : selectedRoutePoints().map(point => point.coordinates).filter(Boolean);
    if (!state.yandexReady || !state.yandexMap || !line.length) return;
    const longitudes = line.map(coordinates => coordinates[1]);
    const latitudes = line.map(coordinates => coordinates[0]);
    state.yandexMap.update({
      location: {
        bounds: [
          [Math.min(...longitudes), Math.min(...latitudes)],
          [Math.max(...longitudes), Math.max(...latitudes)]
        ],
        duration: 500
      }
    });
  }

  function setMapProvider(provider) {
    let requested = provider === "osm" ? "osm" : "yandex";
    if (requested === "yandex" && state.yandexStatus === "failed") {
      requested = "osm";
      showToast("Яндекс Карта пока недоступна. Обновите страницу после активации ключа.");
    }
    state.mapProvider = requested;
    els.yandexMap.hidden = requested !== "yandex";
    els.map.hidden = requested !== "osm";
    document.querySelectorAll("[data-map-provider]").forEach(button => {
      const active = button.dataset.mapProvider === requested;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    if (requested === "yandex") {
      if (!state.yandexReady) els.mapPanel.classList.add("is-map-loading");
      else {
        els.mapPanel.classList.remove("is-map-loading");
        window.setTimeout(fitYandexRoute, 0);
      }
      return;
    }

    els.mapPanel.classList.remove("is-map-loading");
    if (state.map && state.photoLayer) {
      if (state.photosVisible && !state.map.hasLayer(state.photoLayer)) state.photoLayer.addTo(state.map);
      if (!state.photosVisible && state.map.hasLayer(state.photoLayer)) state.map.removeLayer(state.photoLayer);
    }
    window.setTimeout(() => {
      if (!state.map) return;
      state.map.invalidateSize();
      fitWholeRoute();
    }, 0);
  }

  function fitWholeRoute() {
    if (state.mapProvider === "yandex") {
      fitYandexRoute();
      return;
    }
    if (!state.map) return;
    const routeLine = activeRouteLine().length ? activeRouteLine() : selectedRoutePoints().map(point => point.coordinates).filter(Boolean);
    if (routeLine.length) state.map.fitBounds(L.latLngBounds(routeLine), { padding: [55, 55] });
  }

  async function toggleMapFullscreen() {
    const panel = els.mapPanel;
    if (!document.fullscreenElement) {
      if (!panel.requestFullscreen) {
        showToast("Полноэкранный режим не поддерживается этим браузером");
        return;
      }
      await panel.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  }

  function renderFilters() {
    const chapters = new Set(selectedRoutePoints().map(point => point.chapter));
    const items = [{ id: "all", title: "Все" }, ...route.chapters.filter(chapter => chapters.has(chapter.id))];
    els.chapterFilter.innerHTML = items.map(item => `<button class="filter-chip ${item.id === state.filter ? "is-active" : ""}" type="button" data-filter="${item.id}">${item.title}</button>`).join("");
  }

  function renderPlanFilters() {
    const chapters = new Set(selectedRoutePoints().map(point => point.chapter));
    if (state.planFilter !== "all" && !chapters.has(state.planFilter)) state.planFilter = "all";
    const items = [{ id: "all", title: "Все главы" }, ...route.chapters.filter(chapter => chapters.has(chapter.id))];
    els.planFilters.innerHTML = items.map(item => `<button class="filter-chip ${item.id === state.planFilter ? "is-active" : ""}" type="button" data-plan-filter="${item.id}">${item.title}</button>`).join("");
  }

  function russianPlural(count, one, few, many) {
    const absolute = Math.abs(Number(count)) % 100;
    const last = absolute % 10;
    if (absolute > 10 && absolute < 20) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
  }

  function renderPlan() {
    const points = selectedRoutePoints();
    const total = points.length;
    const isReady = point => researchById.has(point.id) || point.sharedStatus === "published";
    const ready = points.filter(isReady).length;
    els.routePlanTitle.textContent = `${total} ${russianPlural(total, "точка", "точки", "точек")} маршрута`;
    els.routePlanRouteName.textContent = selectedRoute().title;
    els.readyCount.textContent = ready;
    els.readyLabel.textContent = ready === 1 ? "карточка готова" : `${russianPlural(ready, "карточка", "карточки", "карточек")} готовы`;
    els.readinessBar.style.width = `${total ? (ready / total) * 100 : 0}%`;
    const visible = state.planFilter === "all" ? points : points.filter(point => point.chapter === state.planFilter);
    els.planGrid.innerHTML = visible.length ? visible.map(point => {
      const curated = researchById.get(point.id);
      const ready = isReady(point);
      const summary = point.intro || "";
      const photo = allPhotos().find(item => item.pointId === point.id);
      const action = `<button class="plan-action" type="button" data-open-plan="${escapeHtml(point.id)}">Открыть карточку →</button>`;
      const editAction = `<button class="plan-action" type="button" data-edit-point="${escapeHtml(point.id)}">${userIsAuthenticated() ? "✎ Редактировать" : "Добавить материал →"}</button>`;
      const hasEvidenceImages = (pointVisualEvidence(point.id).images || []).length > 0;
      const photoAction = photo ? `<button class="plan-action" type="button" data-photo-id="${escapeHtml(photo.id)}">▣ Есть фото</button>` : hasEvidenceImages ? `<button class="plan-action" type="button" data-open-plan="${escapeHtml(point.id)}">▣ Фото и документы</button>` : "";
      const addPhotoAction = `<button class="plan-action" type="button" data-add-photo-point="${escapeHtml(point.id)}">＋ Фото</button>`;
      const statusText = curated ? "✓ исторический материал подготовлен" : ready ? "✓ карточка готова" : "○ исследуем";
      const coordinateNote = Array.isArray(point.coordinates) ? "" : '<span class="plan-coordinate-note">Ещё не отмечена на карте</span>';
      return `<li class="plan-item ${ready ? "plan-item--ready" : ""}" data-route-point-id="${escapeHtml(point.id)}"><span class="plan-item__number">${escapeHtml(pointDisplayNumber(point))}</span><div><h3>${escapeHtml(pointLabel(point))}</h3>${summary ? `<p class="plan-item__summary">${escapeHtml(summary)}</p>` : ""}<div class="plan-item__meta"><span class="plan-status">${statusText}</span>${coordinateNote}${photoAction}${restrictedEditing() ? "" : addPhotoAction}${action}${canEditCard(point.id) ? editAction : ""}</div></div></li>`;
    }).join("") : '<li class="plan-empty">В этом маршруте пока нет точек для выбранного раздела.</li>';
  }

  function renderPhotos() {
    const routeOrder = new Map(selectedRoutePoints().map((point, index) => [point.id, index]));
    els.photoStrip.innerHTML = allPhotos()
      .filter(photo => pointIsOnSelectedRoute(photo.pointId))
      .sort((a, b) => routeOrder.get(a.pointId) - routeOrder.get(b.pointId))
      .map(photo => `<button class="photo-card${photo.isDraft ? " photo-card--draft" : ""}" type="button" data-photo-id="${escapeHtml(photo.id)}"><span class="photo-card__preview"><img src="${escapeHtml(displayPhoto(photo.src))}" alt="${escapeHtml(photo.alt || photo.title)}" loading="lazy" decoding="async"></span><span class="photo-card__copy"><span>${photo.isDraft ? "Черновик" : `Точка ${escapeHtml(photoPointDetails(photo.pointId)?.number ?? "—")}`}</span><strong>${escapeHtml(photo.title)}</strong><small>${escapeHtml(photo.date || "Дата уточняется")}</small><small class="photo-card__caption">${escapeHtml(photo.caption || "")}</small><small class="photo-card__author">Автор: ${escapeHtml(photo.author || "Не указан")}</small></span></button>`).join("");
  }

  function openPhoto(photoId) {
    const photo = allPhotos().find(item => item.id === photoId);
    if (!photo) return;
    const sharedDeleteAction = canDeleteSharedPhoto(photo)
      ? `<p><button class="text-button text-button--danger" type="button" data-delete-shared-photo="${escapeHtml(photo.id)}">Удалить фотографию из галереи</button></p>`
      : "";
    const draftAction = photo.isShared
      ? `${photo.isDraft ? '<p class="muted">Общий фоточерновик ожидает редакторской проверки.</p>' : ""}${sharedDeleteAction}`
      : photo.isDraft
        ? `<p><button class="text-button text-button--danger" type="button" data-delete-photo-draft="${photo.id}">Удалить этот черновик</button></p>`
        : `<p><button class="text-button" type="button" data-edit-point="${photo.pointId}">Уточнить подпись или автора →</button></p>`;
    els.photoDialogContent.innerHTML = `<img class="photo-viewer__image" src="${displayPhoto(photo.src)}" alt="${escapeHtml(photo.alt || photo.title)}"><div class="photo-viewer__copy"><p class="eyebrow">${photo.isDraft ? "Черновик участника" : `Фото · точка ${escapeHtml(photoPointDetails(photo.pointId)?.number ?? "—")}`}</p><h2>${escapeHtml(photo.title)}</h2><p>${escapeHtml(photo.caption)}</p><div class="photo-meta"><div><strong>Дата</strong><span>${escapeHtml(photo.date || "Не указана")}</span></div><div><strong>Автор</strong><span>${escapeHtml(photo.author)}</span></div><div><strong>Источник</strong><span>${escapeHtml(photo.source || "Личный материал")}</span></div><div><strong>Статус прав</strong><span>${escapeHtml(photo.rightsStatus)}</span></div></div>${restrictedEditing() ? "" : draftAction}</div>`;
    els.photoDialog.showModal();
  }

  function photoPointOptions(selectedPointId = "") {
    const plannedOptions = pointEditorChoices().map(point => ({ id: point.id, title: pointChoiceLabel(point) }));
    const draftOptions = state.edits
      .filter(edit => edit.field === "new-point")
      .map(edit => ({ id: edit.pointId, title: `＋ ${edit.pointName} — новая точка` }));
    els.photoPoint.innerHTML = `<option value="">Выберите точку</option>${[...plannedOptions, ...draftOptions].map(option => `<option value="${escapeHtml(option.id)}"${option.id === selectedPointId ? " selected" : ""}>${escapeHtml(option.title)}</option>`).join("")}`;
  }

  function renderCoordinatePointOptions(selectedPointId = "") {
    const select = document.querySelector("#coordinatePoint");
    const previous = selectedPointId || select.value;
    select.innerHTML = `<option value="">Выберите точку</option><option value="__new__">＋ Добавить новую точку</option>${pointEditorChoices().map(point => `<option value="${escapeHtml(point.id)}">${escapeHtml(pointChoiceLabel(point))}</option>`).join("")}`;
    if ([...select.options].some(option => option.value === previous)) select.value = previous;
  }

  function openPhotoUpload(pointId = "") {
    if (restrictedEditing()) return;
    if (els.pointDialog.open) els.pointDialog.close();
    if (els.photoDialog.open) els.photoDialog.close();
    if (els.draftPointDialog.open) els.draftPointDialog.close();
    els.photoUploadForm.reset();
    els.photoUploadPreview.hidden = true;
    els.photoUploadPreview.querySelector("img").removeAttribute("src");
    photoPointOptions(pointId);
    els.savePhotoButton.textContent = userIsAuthenticated() ? "Добавить в общую карту" : "Сохранить черновик";
    els.photoUploadDialog.querySelector(".muted").textContent = userIsAuthenticated()
      ? "Снимок будет уменьшен для телефона и загружен в общую карту как черновик для редакторской проверки."
      : "Снимок будет уменьшен для телефона и сохранён как черновик только на этом устройстве. Затем выгрузите материалы редактору.";
    els.photoUploadDialog.showModal();
  }

  function previewSelectedPhoto() {
    const file = els.photoFile.files?.[0];
    if (!file) {
      els.photoUploadPreview.hidden = true;
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    const image = els.photoUploadPreview.querySelector("img");
    image.onload = () => URL.revokeObjectURL(previewUrl);
    image.src = previewUrl;
    els.photoUploadPreview.hidden = false;
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const url = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Не удалось прочитать изображение"));
      };
      image.src = url;
    });
  }

  async function optimizePhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error("Выберите фотографию JPG, PNG или WebP");
    if (file.size > 15 * 1024 * 1024) throw new Error("Файл больше 15 МБ — выберите фотографию меньшего размера");
    const image = await loadImage(file);
    const maxSide = 1400;
    const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", .76);
    if (dataUrl.length > 1_200_000) throw new Error("После обработки снимок всё ещё слишком большой. Обрежьте его и попробуйте снова");
    return dataUrl;
  }

  async function changePointCover(pointId) {
    if (restrictedEditing()) return;
    if (!requireParticipant("Чтобы изменить обложку, войдите как участник")) return;
    const point = guidedPoints.find(item => item.id === pointId);
    const record = state.sharedPointRecords.find(item => item.id === pointId) || pointRecordForEditor(pointId);
    if (!point || !record) {
      showToast("Не удалось найти карточку точки");
      return;
    }

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      showToast("Обрабатываем фотографию для обложки…");
      try {
        const src = await optimizePhoto(file);
        const response = await fetch(src);
        const blob = await response.blob();
        const optimizedFile = new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
        const uploaded = await community.uploadPointCover({ pointId, file: optimizedFile });
        await community.savePoint({
          ...record,
          content: {
            ...(record.content || {}),
            coverImage: uploaded.publicUrl,
            coverImageAlt: `Фотография для обложки точки «${record.title}»`,
            coverStoragePath: uploaded.storagePath
          }
        });
        await refreshCommunityWorkspace({ quiet: true });
        openPoint(pointId);
        showToast("Новая обложка сохранена для всех участников");
      } catch (error) {
        showToast(error.message || "Не удалось изменить обложку");
      }
    }, { once: true });
    input.click();
  }

  async function resetPointCover(pointId) {
    if (restrictedEditing()) return;
    if (!requireParticipant("Чтобы изменить обложку, войдите как участник")) return;
    const record = state.sharedPointRecords.find(item => item.id === pointId);
    if (!record) {
      showToast("Не удалось найти карточку точки");
      return;
    }
    const content = { ...(record.content || {}) };
    delete content.coverImage;
    delete content.coverImageAlt;
    delete content.coverStoragePath;
    try {
      await community.savePoint({ ...record, content });
      await refreshCommunityWorkspace({ quiet: true });
      openPoint(pointId);
      showToast("Обложка снова выбирается из фотографий точки");
    } catch (error) {
      showToast(error.message || "Не удалось вернуть исходную обложку");
    }
  }

  function deletePhotoDraft(photoId) {
    state.photoDrafts = state.photoDrafts.filter(photo => photo.id !== photoId);
    savePhotoDrafts();
    renderPhotos();
    renderPhotoLayer();
    renderPlan();
    renderYandexObjects();
    if (els.photoDialog.open) els.photoDialog.close();
    showToast("Черновик фотографии удалён");
  }

  async function deleteSharedPhoto(photoId) {
    try {
      await community.deletePhoto(photoId);
      if (els.photoDialog.open) els.photoDialog.close();
      await refreshCommunityWorkspace({ quiet: true });
      showToast("Фотография удалена из общей галереи");
    } catch (error) {
      showToast(error.message || "Не удалось удалить фотографию");
    }
  }

  async function archiveSharedPoint(pointId) {
    try {
      await community.archivePoint(pointId);
      if (els.sharedPointDialog.open) els.sharedPointDialog.close();
      await refreshCommunityWorkspace({ quiet: true });
      showToast("Точка удалена из маршрута");
    } catch (error) {
      showToast(error.message || "Не удалось удалить точку");
    }
  }

  function setCoordinateMode(enabled) {
    if (enabled && restrictedEditing()) return;
    if (enabled && state.routeEditMode) setRouteEditMode(false);
    if (enabled && state.routeReviewMode) setRouteReviewMode(false);
    if (!enabled) {
      state.relocatingDraftId = null;
      state.relocatingSharedPointId = null;
    }
    state.coordinateMode = enabled;
    els.mapPanel.classList.toggle("is-coordinate-mode", enabled);
    const button = document.querySelector("#coordinateModeButton");
    button.classList.toggle("is-active", enabled);
    button.setAttribute("aria-pressed", String(enabled));
    if (enabled) showToast("Нажмите на карте в месте остановки группы");
  }

  function setRouteReviewMode(enabled) {
    if (enabled && restrictedEditing()) return;
    if (enabled && state.routeEditMode) setRouteEditMode(false);
    if (enabled && state.coordinateMode) setCoordinateMode(false);
    state.routeReviewMode = enabled;
    els.mapPanel.classList.toggle("is-route-review-mode", enabled);
    const button = document.querySelector("#routeReviewButton");
    button.classList.toggle("is-active", enabled);
    button.setAttribute("aria-pressed", String(enabled));
    if (enabled) showToast("Нажмите на проблемное место красной линии");
  }

  function updateRouteEditor() {
    const count = state.routeDraft.length;
    els.routeEditorCount.textContent = `${count} ${count === 1 ? "узел" : count > 1 && count < 5 ? "узла" : "узлов"}`;
    document.querySelector("#routeUndoButton").disabled = count === 0 || state.routeSaving;
    document.querySelector("#routeSaveButton").disabled = count < 2 || state.routeSaving;
    document.querySelector("#routeResetButton").disabled = state.routeSaving;
    document.querySelector("#routeCancelButton").disabled = state.routeSaving;
    updateRouteSummary();
    redrawLeafletRoute();
    renderYandexObjects();
  }

  function setRouteEditMode(enabled) {
    if (enabled && restrictedEditing()) return;
    if (enabled && !requireParticipant("Для общего маршрута войдите как участник")) return;
    if (enabled) {
      if (state.coordinateMode) setCoordinateMode(false);
      if (state.routeReviewMode) setRouteReviewMode(false);
      state.routeDraft = activeRouteLine().map(coordinate => [...coordinate]);
      showToast(state.routeDraft.length ? "Линия выбранного маршрута открыта для редактирования" : "Поставьте первый узел, затем ведите линию по улицам");
    }
    state.routeEditMode = enabled;
    if (!enabled) state.routeDraft = [];
    els.routeEditor.hidden = !enabled;
    els.mapPanel.classList.toggle("is-route-edit-mode", enabled);
    const button = document.querySelector("#routeEditButton");
    button.classList.toggle("is-active", enabled);
    button.setAttribute("aria-pressed", String(enabled));
    updateRouteEditor();
  }

  function addRouteNode(latlng) {
    if (!state.routeEditMode || state.routeSaving) return;
    const coordinate = [Number(latlng.lat), Number(latlng.lng)];
    const previous = state.routeDraft.at(-1);
    if (previous && distanceMeters(previous, coordinate) < 4) {
      showToast("Эта точка слишком близко к предыдущей");
      return;
    }
    state.routeDraft.push(coordinate);
    updateRouteEditor();
  }

  function nearestPointId(coordinate) {
    const candidates = state.sharedPointRecords
      .filter(point => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
      .map(point => ({ id: point.id, distance: distanceMeters(coordinate, [point.latitude, point.longitude]) }))
      .sort((a, b) => a.distance - b.distance);
    return candidates[0]?.distance <= 30 ? candidates[0].id : "";
  }

  async function saveSharedRoute() {
    if (!requireParticipant() || state.routeDraft.length < 2 || state.routeSaving) return;
    const routeId = state.activeRouteId;
    const coordinates = state.routeDraft.map(coordinate => [...coordinate]);
    const button = document.querySelector("#routeSaveButton");
    state.routeSaving = true;
    els.routeSelect.disabled = true;
    updateRouteEditor();
    button.disabled = true;
    button.textContent = "Сохраняем…";
    try {
      // The existing RPC replaces only 'main'; never call it for another route.
      if (routeId === "main") {
        const waypoints = coordinates.map((coordinate, index) => ({
          lat: coordinate[0], lng: coordinate[1], pointId: nearestPointId(coordinate),
          kind: index === 0 || index === coordinates.length - 1 ? "stop" : "via"
        }));
        await community.saveRouteWaypoints(waypoints);
        state.sharedWaypoints = coordinates;
        state.allSharedWaypoints = [
          ...state.allSharedWaypoints.filter(item => item.route_id !== "main"),
          ...coordinates.map((coordinate, index) => ({ route_id: "main", position: index + 1, latitude: coordinate[0], longitude: coordinate[1] }))
        ];
      } else {
        localStorage.setItem("kem-route-line-v1:" + routeId, JSON.stringify(coordinates));
      }
      state.routeCoordinates = coordinates;
      setRouteEditMode(false);
      refreshWorkspaceViews();
      showToast(routeId === "main" ? "Основной маршрут сохранён для всех участников" : "Линия маршрута сохранена на этом устройстве");
    } catch (error) {
      showToast(error.message || "Не удалось сохранить маршрут");
    } finally {
      state.routeSaving = false;
      els.routeSelect.disabled = false;
      updateRouteEditor();
      button.textContent = routeId === "main" ? "Сохранить для всех" : "Сохранить на устройстве";
      button.disabled = state.routeEditMode && state.routeDraft.length < 2;
    }
  }

  function captureRouteIssue(latlng) {
    setRouteReviewMode(false);
    document.querySelector("#routeIssueLat").value = latlng.lat.toFixed(6);
    document.querySelector("#routeIssueLng").value = latlng.lng.toFixed(6);
    els.routeIssueDialog.showModal();
  }

  function saveRouteIssues() {
    localStorage.setItem(STORAGE_ROUTE_ISSUES, JSON.stringify(state.routeIssues));
    renderRouteIssues();
  }

  function renderRouteIssues() {
    els.routeIssueCount.textContent = `замечаний: ${selectedRouteIssues().length}`;
    if (state.routeIssueLayer && window.L) {
      state.routeIssueLayer.clearLayers();
      selectedRouteIssues().forEach(issue => {
        if (!Array.isArray(issue.coordinates) || issue.coordinates.length !== 2) return;
        const typeLabel = ROUTE_ISSUE_TYPES[issue.type] || ROUTE_ISSUE_TYPES.other;
        const marker = L.marker(issue.coordinates, {
          icon: L.divIcon({
            className: "",
            html: '<div class="route-issue-marker"><span>!</span></div>',
            iconSize: [34, 34],
            iconAnchor: [17, 34],
            popupAnchor: [0, -32]
          })
        }).addTo(state.routeIssueLayer);
        marker.bindPopup(`<strong>${escapeHtml(typeLabel)}</strong><br><small>${escapeHtml(issue.detail || "Без комментария")}</small><br><button class="popup-button" onclick="window.deleteKemRouteIssue('${issue.id}')">Удалить замечание</button>`);
      });
    }
    renderYandexObjects();
  }

  function deleteRouteIssue(issueId) {
    state.routeIssues = state.routeIssues.filter(issue => issue.id !== issueId);
    saveRouteIssues();
    showToast("Замечание удалено");
  }

  function renderCoordinateDrafts() {
    if (state.coordinateDraftLayer && window.L) {
      state.coordinateDraftLayer.clearLayers();
      state.edits.filter(edit => ["coordinate", "new-point"].includes(edit.field) && Array.isArray(edit.coordinates) && pointIsOnSelectedRoute(edit.pointId)).forEach(edit => {
        const isNewPoint = edit.field === "new-point";
        const marker = L.marker(edit.coordinates, {
          icon: L.divIcon({
            className: "",
            html: isNewPoint
              ? namedPointMarkerHtml(edit.pointName)
              : '<div class="coordinate-draft-marker"><span>✓</span></div>',
            iconSize: isNewPoint ? [220, 64] : [34, 34],
            iconAnchor: isNewPoint ? [110, 60] : [17, 34],
            popupAnchor: [0, isNewPoint ? -58 : -32]
          })
        }).addTo(state.coordinateDraftLayer);
        const action = isNewPoint
          ? `<button class="popup-button" onclick="window.openKemDraftPoint('${edit.id}')">Открыть черновик →</button>`
          : `<button class="popup-button" onclick="window.deleteKemCoordinateDraft('${edit.id}')">Удалить уточнение</button>`;
        marker.bindPopup(`<strong>${escapeHtml(edit.pointName)}</strong><br><small>${isNewPoint ? "Новая экскурсионная точка" : "Уточнение координаты"}</small>${edit.source ? `<br><small>${escapeHtml(edit.source)}</small>` : ""}<br>${action}`);
      });
    }
    renderYandexObjects();
  }

  function deleteCoordinateDraft(editId) {
    const draft = state.edits.find(edit => edit.id === editId);
    state.edits = state.edits.filter(edit => edit.id !== editId && !(draft?.field === "new-point" && edit.pointId === draft.pointId));
    if (draft?.field === "new-point") {
      state.photoDrafts = state.photoDrafts.filter(photo => photo.pointId !== draft.pointId);
      savePhotoDrafts();
      renderPhotos();
      renderPhotoLayer();
      renderPlan();
    }
    localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
    renderCoordinateDrafts();
    if (els.draftPointDialog.open) els.draftPointDialog.close();
    showToast("Черновик точки удалён");
  }

  function openDraftPoint(editId) {
    if (restrictedEditing()) return;
    const draft = state.edits.find(edit => edit.id === editId && edit.field === "new-point");
    if (!draft) return;
    if (userIsAuthenticated()) {
      openSharedPointEditor(draft.pointId);
      return;
    }
    els.draftPointForm.reset();
    els.draftPointEditId.value = draft.id;
    els.draftPointName.value = draft.pointName || "";
    els.draftPointNote.value = draft.source || "";
    els.draftPointAuthor.value = draft.author || "";
    els.draftPointLat.value = Number(draft.coordinates?.[0]).toFixed(6);
    els.draftPointLng.value = Number(draft.coordinates?.[1]).toFixed(6);
    els.draftPointDialog.showModal();
  }

  function startDraftRelocation(editId) {
    const draft = state.edits.find(edit => edit.id === editId && edit.field === "new-point");
    if (!draft) return;
    els.draftPointDialog.close();
    state.relocatingDraftId = draft.id;
    setCoordinateMode(true);
    showToast(`Нажмите новое место для точки «${draft.pointName}»`);
  }

  function startSharedPointRelocation() {
    if (restrictedEditing()) return;
    if (!requireParticipant()) return;
    const pointId = document.querySelector("#sharedPointId").value;
    const pointTitle = document.querySelector("#sharedPointTitle").value.trim() || "точки";
    if (!pointId) return;
    els.sharedPointDialog.close();
    state.relocatingSharedPointId = pointId;
    setCoordinateMode(true);
    els.mapPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => state.map?.invalidateSize(), 350);
    showToast(`Нажмите новое место для точки «${pointTitle}»`);
  }

  function updateCoordinatePointMode() {
    const isNewPoint = document.querySelector("#coordinatePoint").value === "__new__";
    els.coordinateNewPointLabel.hidden = !isNewPoint;
    els.coordinateNewPointName.required = isNewPoint;
    if (isNewPoint) els.coordinateNewPointName.focus();
    else els.coordinateNewPointName.value = "";
  }

  function captureCoordinate(latlng) {
    const relocatingDraftId = state.relocatingDraftId;
    const relocatingSharedPointId = state.relocatingSharedPointId;
    setCoordinateMode(false);
    if (relocatingSharedPointId) {
      document.querySelector("#sharedPointLat").value = latlng.lat.toFixed(6);
      document.querySelector("#sharedPointLng").value = latlng.lng.toFixed(6);
      document.querySelector("#sharedPointCoordinateStatus").value = "needs-check";
      els.sharedPointDialog.showModal();
      showToast("Новое место выбрано. Нажмите «Сохранить для всех»");
      return;
    }
    if (relocatingDraftId) {
      const draft = state.edits.find(edit => edit.id === relocatingDraftId && edit.field === "new-point");
      if (!draft) return;
      draft.coordinates = [latlng.lat, latlng.lng];
      draft.text = `${draft.pointName}: ${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`;
      draft.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
      renderCoordinateDrafts();
      renderPhotoLayer();
      showToast(`Точка «${draft.pointName}» перемещена`);
      return;
    }
    state.coordinatePreview = [latlng.lat, latlng.lng];
    if (state.coordinateMarker) state.coordinateMarker.remove();
    if (state.map && window.L) {
      state.coordinateMarker = L.marker(latlng, {
        icon: L.divIcon({ className: "", html: '<div class="coordinate-marker">＋</div>', iconSize: [30, 30], iconAnchor: [15, 15] })
      }).addTo(state.map);
    }
    renderYandexObjects();
    document.querySelector("#coordinateLat").value = latlng.lat.toFixed(6);
    document.querySelector("#coordinateLng").value = latlng.lng.toFixed(6);
    els.coordinateDialog.showModal();
  }

  function showUserLocation(event) {
    state.userLocation = [event.latlng.lat, event.latlng.lng];
    state.userAccuracy = event.accuracy || 0;
    if (state.map && window.L) {
      if (state.userMarker) state.userMarker.remove();
      if (state.accuracyCircle) state.accuracyCircle.remove();
      state.userMarker = L.marker(event.latlng, {
        icon: L.divIcon({ className: "", html: '<div class="user-marker"></div>', iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(state.map).bindPopup("Вы находитесь здесь");
      state.accuracyCircle = L.circle(event.latlng, { radius: event.accuracy, color: "#1769aa", weight: 1, fillOpacity: .08 }).addTo(state.map);
    }
    renderYandexObjects();
    if (state.mapProvider === "yandex" && state.yandexReady) {
      state.yandexMap.update({ location: { center: toYandexCoordinates(state.userLocation), zoom: 16, duration: 450 } });
    } else if (state.map) {
      state.map.setView(event.latlng, 16);
      state.userMarker?.openPopup();
    }
    const nearest = selectedRoutePoints()
      .filter(point => Array.isArray(point.coordinates))
      .map(point => ({ point, distance: distanceMeters(state.userLocation, point.coordinates) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearest) {
      const distanceText = nearest.distance < 1000 ? `${Math.round(nearest.distance)} м` : `${(nearest.distance / 1000).toFixed(1)} км`;
      showToast(`Ближайшая готовая точка — «${nearest.point.shortTitle}», ${distanceText}`);
    }
  }

  function distanceMeters(from, to) {
    const radians = degrees => degrees * Math.PI / 180;
    const earthRadius = 6371000;
    const lat1 = radians(from[0]);
    const lat2 = radians(to[0]);
    const deltaLat = radians(to[0] - from[0]);
    const deltaLng = radians(to[1] - from[1]);
    const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
    return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function renderPoints() {
    const points = selectedRoutePoints();
    const visible = state.filter === "all" ? points : points.filter(point => point.chapter === state.filter);
    els.pointsList.innerHTML = visible.map(point => {
      const chapter = route.chapters.find(item => item.id === point.chapter);
      const done = state.completed.has(point.id) ? " · пройдено" : "";
      return `<li><button class="point-card" type="button" data-point-id="${escapeHtml(point.id)}" data-status="${escapeHtml(point.coordinateStatus)}"><span class="point-card__number">${escapeHtml(pointDisplayNumber(point))}</span><strong>${escapeHtml(pointLabel(point))}</strong><small>${escapeHtml(chapter?.title || "Маршрут")} · ${escapeHtml(point.duration)}${Array.isArray(point.coordinates) ? "" : " · ещё не отмечена на карте"}${done}</small></button></li>`;
    }).join("");
  }

  function highlightPoint(pointId) {
    document.querySelectorAll(".point-card").forEach(card => card.classList.toggle("is-active", card.dataset.pointId === pointId));
  }

  function statusBadge(point) {
    const check = point.coordinateStatus === "needs-check";
    return `<span class="status-badge ${check ? "status-badge--check" : ""}">${check ? "● Нужна полевая проверка" : "● Координата проверена"}</span>`;
  }

  function sourceList(point) {
    if (!point.sources?.length) return "<li>Источники ещё добавляются участниками проекта.</li>";
    return point.sources.map(source => safeExternalUrl(source.url)
      ? `<li><a href="${escapeHtml(safeExternalUrl(source.url))}" target="_blank" rel="noreferrer">${escapeHtml(source.title)}</a></li>`
      : `<li>${escapeHtml(source.title)}</li>`).join("");
  }

  function safeExternalUrl(value) {
    try {
      const raw = String(value || "").trim();
      if (!raw) return "";
      const url = new URL(raw, window.location.href);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch (_) {
      return "";
    }
  }

  function pointVisualEvidence(pointId) {
    const record = state.sharedPointRecords.find(item => item.id === pointId);
    const content = record?.content || {};
    const saved = Object.prototype.hasOwnProperty.call(content, "visualEvidence");
    const evidence = saved ? content.visualEvidence : window.KEM_VISUAL_EVIDENCE?.[pointId];
    return evidence && typeof evidence === "object" && !Array.isArray(evidence) ? evidence : {};
  }

  function visualEvidence(pointId) {
    const evidence = pointVisualEvidence(pointId);
    const evidenceImages = Array.isArray(evidence.images) ? evidence.images : [];
    const evidenceLinks = Array.isArray(evidence.links) ? evidence.links : [];
    const figures = evidenceImages.filter(item => item && safeExternalUrl(item.url)).map(item => `
      <figure class="visual-evidence__figure">
        <img src="${escapeHtml(displayPhoto(safeExternalUrl(item.url)))}" alt="${escapeHtml(item.alt || item.caption || "Изображение к карточке")}" loading="lazy" decoding="async">
        <p class="visual-evidence__unavailable" hidden>Изображение временно недоступно. ${safeExternalUrl(item.source) ? "Попробуйте открыть ссылку на источник ниже." : "Проверьте ссылку на изображение."}</p>
        <figcaption>
          <strong>${escapeHtml(item.caption || "Изображение к карточке")}</strong>
          <span>${[item.credit ? escapeHtml(item.credit) : "", safeExternalUrl(item.source) ? `<a href="${escapeHtml(safeExternalUrl(item.source))}" target="_blank" rel="noopener noreferrer">источник изображения</a>` : "", item.license ? (safeExternalUrl(item.licenseUrl) ? `<a href="${escapeHtml(safeExternalUrl(item.licenseUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.license)}</a>` : escapeHtml(item.license)) : ""].filter(Boolean).join(" · ")}</span>
        </figcaption>
      </figure>`).join("");
    const links = evidenceLinks.filter(item => item && safeExternalUrl(item.url)).map(item => `<li><a href="${escapeHtml(displayPhoto(safeExternalUrl(item.url)))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label || "Открыть документ")}</a>${item.note ? ` — ${escapeHtml(item.note)}` : ""}</li>`).join("");
    const summary = evidence.summary || (!figures && !links && !evidence.next ? "Материалы для этой точки ещё не добавлены." : "");
    return `<section class="visual-evidence" aria-label="Фото и документы">
      <div class="visual-evidence__heading"><h3>Фото и документы</h3>${canEditCard(pointId) ? `<button class="visual-evidence__edit" type="button" data-edit-visual-evidence="${escapeHtml(pointId)}">✎ Редактировать</button>` : ""}</div>
      ${summary ? `<p>${escapeHtml(summary)}</p>` : ""}
      ${figures ? `<div class="visual-evidence__grid">${figures}</div>` : ""}
      ${links ? `<ul class="visual-evidence__links">${links}</ul>` : ""}
      ${evidence.next ? `<p class="visual-evidence__next"><strong>Что ещё найти или проверить:</strong> ${escapeHtml(evidence.next)}</p>` : ""}
    </section>`;
  }

  let visualEditorSession = null;
  let visualEditorSaving = false;

  function visualEditorField(row, name) {
    return row.querySelector(`[data-visual-field="${name}"]`);
  }

  function addVisualImageRow(image = {}) {
    const row = document.createElement("fieldset");
    row.className = "visual-editor__item";
    row.dataset.visualImageRow = "";
    row.visualOriginal = image && typeof image === "object" ? { ...image } : {};
    const value = name => escapeHtml(row.visualOriginal[name] || "");
    const preview = safeExternalUrl(row.visualOriginal.url);
    row.innerHTML = `
      <legend>Фотография или изображение</legend>
      ${preview ? `<div class="visual-editor__preview"><img src="${escapeHtml(displayPhoto(preview))}" alt="${escapeHtml(row.visualOriginal.alt || row.visualOriginal.caption || "Текущее изображение")}" loading="lazy"><span>Текущее изображение</span></div>` : ""}
      <label>Ссылка на изображение<input type="url" data-visual-field="url" value="${value("url")}" placeholder="https://..."></label>
      ${!restrictedEditing() ? `<label>Или загрузить с устройства<input type="file" data-visual-file accept="image/jpeg,image/png,image/webp"></label>` : ""}
      <p class="form-note">JPG, PNG или WebP, до 10 МБ. Выбранный файл заменит изображение по ссылке.</p>
      <label>Подпись<textarea data-visual-field="caption" rows="2" placeholder="Что изображено и когда сделан снимок">${value("caption")}</textarea></label>
      <details><summary>Автор, источник и права</summary><div class="visual-editor__metadata">
        <label>Автор и учреждение<input data-visual-field="credit" value="${value("credit")}" placeholder="Имя фотографа, архив или музей"></label>
        <label>Ссылка на источник<input type="url" data-visual-field="source" value="${value("source")}" placeholder="https://..."></label>
        <label>Условия использования<input data-visual-field="license" value="${value("license")}" placeholder="Например: с разрешения автора"></label>
        <label>Ссылка на условия использования<input type="url" data-visual-field="licenseUrl" value="${value("licenseUrl")}" placeholder="https://..."></label>
        <label>Описание изображения для незрячих<input data-visual-field="alt" value="${value("alt")}" placeholder="Если не указано, будет использована подпись"></label>
      </div></details>
      <button class="text-button visual-editor__remove" type="button" data-remove-visual-row>Удалить изображение из раздела</button>`;
    els.visualEditorImages.appendChild(row);
    return row;
  }

  function addVisualLinkRow(link = {}) {
    const row = document.createElement("fieldset");
    row.className = "visual-editor__item";
    row.dataset.visualLinkRow = "";
    row.visualOriginal = link && typeof link === "object" ? { ...link } : {};
    const value = name => escapeHtml(row.visualOriginal[name] || "");
    row.innerHTML = `
      <legend>Документ или источник</legend>
      <label>Название<input data-visual-field="label" value="${value("label")}" placeholder="Например: план Кеми в архиве"></label>
      <label>Ссылка на документ или страницу<input type="url" data-visual-field="url" value="${value("url")}" placeholder="https://..."></label>
      <label>Пояснение<textarea data-visual-field="note" rows="2" placeholder="Что можно увидеть в источнике">${value("note")}</textarea></label>
      <button class="text-button visual-editor__remove" type="button" data-remove-visual-row>Удалить документ из раздела</button>`;
    els.visualEditorLinks.appendChild(row);
    return row;
  }

  function openVisualEditor(pointId) {
    if (!canEditCard(pointId)) return;
    if (!requireParticipant("Чтобы редактировать фото и документы, войдите как участник")) return;
    const record = state.sharedPointRecords.find(item => item.id === pointId);
    if (!record) {
      showToast("Сначала сохраните эту точку в общей карте");
      return;
    }
    const content = record.content || {};
    const hasValue = Object.prototype.hasOwnProperty.call(content, "visualEvidence");
    const evidence = pointVisualEvidence(pointId);
    visualEditorSession = {
      pointId,
      baseline: { hasValue, value: hasValue ? JSON.parse(JSON.stringify(content.visualEvidence)) : undefined },
      original: JSON.parse(JSON.stringify(evidence))
    };
    els.visualEditorForm.reset();
    els.visualEditorImages.replaceChildren();
    els.visualEditorLinks.replaceChildren();
    els.visualEditorError.hidden = true;
    document.querySelector("#visualEditorPointName").textContent = record.title || "Точка маршрута";
    document.querySelector("#visualEditorSummary").value = evidence.summary || "";
    document.querySelector("#visualEditorNext").value = evidence.next || "";
    (Array.isArray(evidence.images) ? evidence.images : []).forEach(addVisualImageRow);
    (Array.isArray(evidence.links) ? evidence.links : []).forEach(addVisualLinkRow);
    if (els.pointDialog.open) els.pointDialog.close();
    els.visualEditorDialog.showModal();
    els.visualEditorForm.scrollTop = 0;
  }

  function collectVisualEditor() {
    const field = (row, name) => String(visualEditorField(row, name)?.value || "").trim();
    const validUrl = (url, description) => {
      if (url && !safeExternalUrl(url)) throw new Error(`Проверьте ссылку: ${description}. Используйте адрес http:// или https://`);
    };
    const pendingFiles = [];
    const images = [...els.visualEditorImages.querySelectorAll("[data-visual-image-row]")].map(row => {
      const url = field(row, "url");
      const caption = field(row, "caption");
      const credit = field(row, "credit");
      const source = field(row, "source");
      const license = field(row, "license");
      const licenseUrl = field(row, "licenseUrl");
      const alt = field(row, "alt");
      const file = row.querySelector("[data-visual-file]")?.files?.[0];
      if (!url && !file && !caption && !credit && !source && !license && !licenseUrl && !alt) return null;
      if (!url && !file) throw new Error("Для фотографии укажите ссылку или выберите файл");
      if (!file) validUrl(url, "изображение");
      validUrl(source, "источник изображения");
      validUrl(licenseUrl, "условия использования");
      if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Выберите изображение JPG, PNG или WebP");
      if (file && file.size > 10 * 1024 * 1024) throw new Error("Размер изображения не должен превышать 10 МБ");
      const result = { ...row.visualOriginal, url, caption, credit, source, license, licenseUrl, alt: alt || caption || "Изображение к карточке" };
      if (url !== row.visualOriginal.url) delete result.storagePath;
      if (file) pendingFiles.push({ row, file, result });
      return result;
    }).filter(Boolean);
    const links = [...els.visualEditorLinks.querySelectorAll("[data-visual-link-row]")].map(row => {
      const url = field(row, "url");
      const label = field(row, "label");
      const note = field(row, "note");
      if (!url && !label && !note) return null;
      if (!url) throw new Error("Для документа укажите ссылку на файл или страницу");
      validUrl(url, "документ");
      return { ...row.visualOriginal, url, label: label || "Открыть документ", note };
    }).filter(Boolean);
    return {
      pendingFiles,
      evidence: {
        ...visualEditorSession.original,
        summary: document.querySelector("#visualEditorSummary").value.trim(),
        images,
        links,
        next: document.querySelector("#visualEditorNext").value.trim()
      }
    };
  }

  async function saveVisualEditor(event) {
    event.preventDefault();
    if (!visualEditorSession || !canEditCard(visualEditorSession.pointId) || !requireParticipant()) return;
    els.visualEditorError.hidden = true;
    let draft;
    try { draft = collectVisualEditor(); }
    catch (error) {
      els.visualEditorError.textContent = error.message;
      els.visualEditorError.hidden = false;
      return;
    }
    visualEditorSaving = true;
    const buttons = [...els.visualEditorForm.querySelectorAll("button")];
    buttons.forEach(button => { button.disabled = true; });
    els.visualEditorForm.setAttribute("aria-busy", "true");
    els.visualEditorSave.textContent = "Сохраняем…";
    try {
      for (const upload of draft.pendingFiles) {
        const uploaded = await community.uploadEvidenceImage({ pointId: visualEditorSession.pointId, file: upload.file });
        upload.result.url = uploaded.publicUrl;
        upload.result.storagePath = uploaded.storagePath;
        upload.row.visualOriginal = { ...upload.result };
        visualEditorField(upload.row, "url").value = uploaded.publicUrl;
        upload.row.querySelector("[data-visual-file]").value = "";
      }
      const pointId = visualEditorSession.pointId;
      await community.saveVisualEvidence(pointId, draft.evidence, visualEditorSession.baseline);
      const localRecord = state.sharedPointRecords.find(item => item.id === pointId);
      if (localRecord) localRecord.content = { ...(localRecord.content || {}), visualEvidence: draft.evidence };
      await refreshCommunityWorkspace({ quiet: true });
      els.visualEditorDialog.close();
      openPoint(pointId);
      showToast("Фото и документы сохранены для всех участников");
    } catch (error) {
      els.visualEditorError.textContent = error.message || "Не удалось сохранить раздел";
      els.visualEditorError.hidden = false;
    } finally {
      visualEditorSaving = false;
      buttons.forEach(button => { button.disabled = false; });
      els.visualEditorForm.removeAttribute("aria-busy");
      els.visualEditorSave.textContent = "Сохранить раздел";
    }
  }

  function openPoint(pointId) {
    const guided = guidedPoints.find(item => item.id === pointId);
    const pending = state.sharedPointRecords.find(item => item.id === pointId);
    const point = guided || (pending ? sharedPointToDisplay(pending) : null);
    if (!point) return;
    const selectedIndex = selectedRoutePoints().findIndex(item => item.id === pointId);
    if (selectedIndex >= 0) state.currentPointIndex = selectedIndex;
    highlightPoint(pointId);
    if (Array.isArray(point.coordinates)) {
      if (state.mapProvider === "yandex" && state.yandexReady) {
        state.yandexMap.update({ location: { center: toYandexCoordinates(point.coordinates), zoom: 16, duration: 650 } });
      } else if (state.map) {
        state.map.flyTo(point.coordinates, 16, { duration: .65 });
      }
    }

    const coverActions = userIsAuthenticated() && !restrictedEditing() ? `
      <div class="dialog-visual__actions" aria-label="Обложка карточки">
        <button class="dialog-visual__button" type="button" data-change-point-cover="${escapeHtml(point.id)}">▣ Изменить обложку</button>
        ${point.coverImage ? `<button class="dialog-visual__button dialog-visual__button--danger" type="button" data-reset-point-cover="${escapeHtml(point.id)}">Вернуть фото из галереи</button>` : ""}
      </div>` : "";
    const researchMeta = point.researchPeriod || point.researchConfidence
      ? `<p class="point-research-meta">${point.researchPeriod ? `<span><strong>Период:</strong> ${escapeHtml(point.researchPeriod)}</span>` : ""}${point.researchConfidence ? `<span><strong>Проверка:</strong> уровень ${escapeHtml(point.researchConfidence)}</span>` : ""}</p>`
      : "";
    els.pointDialogContent.innerHTML = `
      ${statusBadge(point)}
      ${selectedIndex >= 0 ? `<p class="eyebrow">Точка ${escapeHtml(pointDisplayNumber(point))} · ${escapeHtml(selectedRoute().title)}</p>` : ""}
      <h2>${escapeHtml(point.title)}</h2>
      ${researchMeta}
      <p class="lead">${escapeHtml(point.intro)}</p>
      ${pointCoverMarkup(point, "dialog", coverActions)}
      <h3>Текст экскурсии</h3><p class="guide-script">${escapeHtml(point.guideText)}</p>
      <h3>Факты и даты</h3>
      <ul class="fact-list">${point.facts.map(fact => `<li>${escapeHtml(fact)}</li>`).join("")}</ul>
      ${routeStopSupplement(point.id)}
      ${visualEvidence(point.id)}
      <h3>Источники</h3><ul class="source-list">${sourceList(point)}</ul>
      <h3>Что показать</h3><p>${escapeHtml(point.show)}</p>
      <h3>Вопрос семье</h3><p>${escapeHtml(point.familyQuestion)}</p>
      <h3>Важно</h3><p>${escapeHtml(point.safety)}</p>
      <details><summary>Редакционные заметки и проверка координат</summary><p class="muted">${escapeHtml(point.coordinateNote)}</p>${point.localCheck ? `<p class="research-note"><strong>Что ещё проверить:</strong> ${escapeHtml(point.localCheck)}</p>` : ""}</details>
      <div class="dialog-actions">
        ${!restrictedEditing() ? `<button class="button button--ghost" type="button" data-add-photo-point="${point.id}">Добавить фото</button>` : ""}
        ${canEditCard(point.id) ? `<button class="button button--ghost" type="button" data-edit-point="${point.id}">${userIsAuthenticated() ? "Редактировать точку" : "Предложить правку"}</button>` : ""}
        ${selectedIndex >= 0 ? `<button class="button button--primary" type="button" data-complete-point="${point.id}">${state.completed.has(point.id) ? "Отметить непройденной" : "Точка пройдена"}</button>` : ""}
      </div>`;
    bindEvidenceImageFallbacks(els.pointDialogContent);
    bindPointCoverFallbacks(els.pointDialogContent);
    if (!els.pointDialog.open) els.pointDialog.showModal();
  }

  function bindEvidenceImageFallbacks(container) {
    container.querySelectorAll(".visual-evidence__figure img").forEach(img => {
      img.addEventListener("error", () => {
        img.hidden = true;
        img.nextElementSibling.hidden = false;
      }, { once: true });
    });
  }

  function renderAuthState() {
    const auth = state.community || {};
    const authenticated = Boolean(auth.authenticated);
    const limited = restrictedEditing();
    document.body.classList.toggle("limited-editing", limited);
    document.querySelector("#profileDisplayName").readOnly = limited;
    const passwordRecovery = Boolean(auth.passwordRecovery);
    const locked = !authenticated || passwordRecovery;
    const wasLocked = document.body.classList.contains("access-locked");
    document.body.classList.toggle("access-locked", locked);
    if (locked && !els.authDialog.open) els.authDialog.showModal();
    if (!locked && wasLocked && els.authDialog.open) els.authDialog.close();
    els.authSignedOut.hidden = authenticated || passwordRecovery;
    els.authRecovery.hidden = !passwordRecovery;
    els.authSignedIn.hidden = !authenticated || passwordRecovery;
    els.accountButton.classList.toggle("is-authenticated", authenticated);
    document.querySelector("#passwordFormEmail").textContent = passwordRecovery ? auth.user?.email || "" : "";
    document.querySelector("#authEmail").required = !authenticated && !passwordRecovery;
    if (passwordRecovery) {
      els.accountButton.textContent = "Новый пароль";
      return;
    }
    if (!authenticated) {
      els.accountButton.textContent = "Войти";
      return;
    }
    const profileName = auth.profile?.display_name || auth.user?.email?.split("@")[0] || "Участник";
    const roles = { participant: "участник", moderator: "редактор", admin: "администратор" };
    els.accountButton.textContent = profileName.split(/\s+/)[0].slice(0, 18);
    document.querySelector("#profileName").textContent = profileName;
    document.querySelector("#profileEmail").textContent = auth.user?.email || "";
    document.querySelector("#profileRole").textContent = limited ? "Демо-доступ" : roles[auth.profile?.role] || "участник";
    document.querySelector("#profileAvatar").textContent = profileName.trim().charAt(0).toUpperCase() || "У";
    document.querySelector("#profileDisplayName").value = profileName;
  }

  function formatSources(sources) {
    return (sources || []).map(source => `${source.title || "Источник"} | ${source.url || ""}`).join("\n");
  }

  function parseSources(value) {
    return String(value || "").split(/\n+/).map(line => line.trim()).filter(Boolean).map(line => {
      const separator = line.indexOf("|");
      if (separator < 0) return { title: line, url: "" };
      return { title: line.slice(0, separator).trim() || "Источник", url: line.slice(separator + 1).trim() };
    });
  }

  function pointRecordForEditor(pointId) {
    const shared = state.sharedPointRecords.find(point => point.id === pointId);
    if (shared) {
      const display = sharedPointToDisplay(shared);
      return {
        ...shared,
        content: {
          ...(shared.content || {}),
          researchRevision: display.researchRevision || shared.content?.researchRevision || "",
          duration: display.duration,
          coordinateNote: display.coordinateNote,
          intro: display.intro,
          facts: display.facts,
          show: display.show,
          guideText: display.guideText,
          familyQuestion: display.familyQuestion,
          safety: display.safety,
          sources: display.sources
        }
      };
    }
    const planned = route.plannedPoints.find(point => point.id === pointId);
    const guided = guidedPoints.find(point => point.id === pointId);
    const localDraft = state.edits.find(edit => edit.field === "new-point" && edit.pointId === pointId);
    if (!planned && !guided && localDraft) {
      const maxOrder = route.plannedPoints.reduce((maximum, point) => Math.max(maximum, Number(point.number) || 0), 0);
      return {
        id: localDraft.pointId,
        route_order: maxOrder + 1,
        chapter: "railway",
        title: localDraft.pointName || "Новая точка",
        short_title: localDraft.pointName || "Новая точка",
        latitude: Number(localDraft.coordinates?.[0]),
        longitude: Number(localDraft.coordinates?.[1]),
        coordinate_status: "needs-check",
        status: "draft",
        content: {
          coordinateNote: localDraft.source || "Новая координата участника; требуется полевая проверка.",
          intro: "",
          facts: [],
          show: "",
          guideText: "",
          familyQuestion: "",
          safety: "",
          sources: []
        }
      };
    }
    if (!planned && !guided) return null;
    return {
      id: pointId,
      route_order: planned?.number ?? guided?.number ?? null,
      chapter: planned?.chapter || guided?.chapter || "railway",
      title: guided?.title || planned?.title || "Новая точка",
      short_title: guided?.shortTitle || planned?.title || "",
      latitude: guided?.coordinates?.[0] ?? null,
      longitude: guided?.coordinates?.[1] ?? null,
      coordinate_status: guided?.coordinateStatus || "needs-check",
      status: guided ? "published" : "research",
      content: guided ? {
        ...curatedContentPayload(researchById.get(pointId)),
        duration: guided.duration,
        coordinateNote: guided.coordinateNote,
        image: guided.image,
        imageAlt: guided.imageAlt,
        intro: guided.intro,
        facts: guided.facts,
        show: guided.show,
        guideText: guided.guideText,
        familyQuestion: guided.familyQuestion,
        safety: guided.safety,
        sources: guided.sources
      } : {}
    };
  }

  function openSharedPointEditor(pointId) {
    if (!canEditCard(pointId)) return;
    if (!requireParticipant()) return;
    const point = pointRecordForEditor(pointId);
    if (!point) return;
    const content = point.content || {};
    [els.pointDialog, els.photoDialog, els.draftPointDialog].forEach(dialog => dialog?.open && dialog.close());
    els.sharedPointForm.reset();
    document.querySelector("#sharedPointId").value = point.id;
    document.querySelector("#sharedPointOrder").value = point.route_order ?? "";
    const routeNumber = pointDisplayNumber(point);
    document.querySelector("#sharedPointRouteId").value = state.activeRouteId;
    document.querySelector("#sharedPointOriginalNumber").value = routeNumber;
    const orderInput = document.querySelector("#sharedPointRouteNumber");
    orderInput.disabled = restrictedEditing() || routeNumber === "—";
    orderInput.required = routeNumber !== "—";
    orderInput.max = selectedRoutePoints().length;
    orderInput.value = routeNumber === "—" ? "" : routeNumber;
    document.querySelector("#sharedPointChapter").value = point.chapter || "railway";
    document.querySelector("#sharedPointTitle").value = point.title || "";
    document.querySelector("#sharedPointShortTitle").value = point.short_title || "";
    document.querySelector("#sharedPointStatus").value = point.status || "research";
    document.querySelector("#sharedPointCoordinateStatus").value = point.coordinate_status || "needs-check";
    document.querySelector("#sharedPointDuration").value = content.duration || "";
    document.querySelector("#sharedPointLat").value = Number.isFinite(point.latitude) ? point.latitude : "";
    document.querySelector("#sharedPointLng").value = Number.isFinite(point.longitude) ? point.longitude : "";
    document.querySelector("#sharedPointCoordinateNote").value = content.coordinateNote || "";
    document.querySelector("#sharedPointIntro").value = content.intro || "";
    document.querySelector("#sharedPointFacts").value = (content.facts || []).join("\n");
    document.querySelector("#sharedPointShow").value = content.show || "";
    document.querySelector("#sharedPointGuideText").value = content.guideText || "";
    document.querySelector("#sharedPointFamilyQuestion").value = content.familyQuestion || "";
    document.querySelector("#sharedPointSafety").value = content.safety || "";
    document.querySelector("#sharedPointSources").value = formatSources(content.sources);
    const deleteButton = document.querySelector("#sharedPointDeleteButton");
    deleteButton.hidden = !canDeleteSharedPoint();
    deleteButton.dataset.deleteSharedPoint = point.id;
    els.sharedPointDialog.showModal();
  }

  function openEdit(pointId) {
    if (!canEditCard(pointId)) return;
    if (userIsAuthenticated()) {
      openSharedPointEditor(pointId);
      return;
    }
    const draft = state.edits.find(edit => edit.field === "new-point" && edit.pointId === pointId);
    const point = guidedPoints.find(item => item.id === pointId)
      || route.plannedPoints.find(item => item.id === pointId)
      || (draft ? { id: draft.pointId, title: draft.pointName } : null);
    if (!point) return;
    if (els.pointDialog.open) els.pointDialog.close();
    if (els.photoDialog.open) els.photoDialog.close();
    if (els.draftPointDialog.open) els.draftPointDialog.close();
    els.editForm.reset();
    document.querySelector("#editPointId").value = point.id;
    document.querySelector("#editPointName").value = point.title;
    els.editDialog.showModal();
  }

  function enterGuide(pointIndex = 0) {
    const points = selectedRoutePoints();
    if (!points.length) { showToast("В выбранном маршруте пока нет подготовленных точек"); return; }
    state.currentPointIndex = Math.min(Math.max(pointIndex, 0), points.length - 1);
    document.querySelector(".map-panel").hidden = true;
    els.pointsPanel.hidden = true;
    els.guidePanel.hidden = false;
    document.querySelectorAll(".segmented__button").forEach(button => button.classList.toggle("is-active", button.dataset.view === "guide"));
    renderGuide();
    document.querySelector(".workspace").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function exitGuide() {
    document.querySelector(".map-panel").hidden = false;
    els.pointsPanel.hidden = false;
    els.guidePanel.hidden = true;
    document.querySelectorAll(".segmented__button").forEach(button => button.classList.toggle("is-active", button.dataset.view === "map"));
    window.setTimeout(() => {
      if (state.mapProvider === "osm") state.map?.invalidateSize();
      else fitYandexRoute();
    }, 0);
  }

  function renderGuide() {
    const points = selectedRoutePoints();
    const point = points[state.currentPointIndex];
    if (!point) {
      els.guideStep.textContent = "Нет точек";
      els.guideContent.innerHTML = '<p class="lead">В выбранном маршруте пока нет подготовленных точек.</p>';
      document.querySelector("#previousPointButton").disabled = true;
      document.querySelector("#nextPointButton").disabled = true;
      return;
    }
    document.querySelector("#nextPointButton").disabled = false;
    els.guideStep.textContent = `Точка ${state.currentPointIndex + 1} из ${points.length} · ${selectedRoute().title}`;
    els.guideContent.innerHTML = `<div class="guide-layout">
      ${pointCoverMarkup(point, "guide")}
      <div class="guide-copy">
        ${statusBadge(point)}
        <h2>${escapeHtml(point.title)}</h2>
        ${point.researchPeriod ? `<p class="point-research-meta"><span><strong>Период:</strong> ${escapeHtml(point.researchPeriod)}</span></p>` : ""}
        <p class="lead">${escapeHtml(point.intro)}</p>
        <div class="guide-blocks">
          <section class="guide-block guide-block--script"><h3>Текст экскурсии</h3><p class="guide-script">${escapeHtml(point.guideText)}</p></section>
          <section class="guide-block guide-block--script"><h3>Факты и даты</h3><ul class="fact-list">${point.facts.map(fact => `<li>${escapeHtml(fact)}</li>`).join("")}</ul></section>
          <section class="guide-block"><h3>Что показать</h3><p>${escapeHtml(point.show)}</p></section>
          <section class="guide-block"><h3>Спросить семью</h3><p>${escapeHtml(point.familyQuestion)}</p></section>
          <section class="guide-block"><h3>Безопасность</h3><p>${escapeHtml(point.safety)}</p></section>
        </div>
        ${routeStopSupplement(point.id)}
        ${visualEvidence(point.id)}
        <section class="guide-reference"><h3>Источники</h3><ul class="source-list">${sourceList(point)}</ul></section>
        ${point.localCheck ? `<details class="guide-reference"><summary>Редакционные заметки</summary><p class="research-note"><strong>Что ещё проверить:</strong> ${escapeHtml(point.localCheck)}</p></details>` : ""}
        ${canEditCard(point.id) ? `<p><button class="text-button" type="button" data-edit-point="${point.id}">Есть уточнение? Предложить правку →</button></p>` : ""}
      </div>
    </div>`;
    bindEvidenceImageFallbacks(els.guideContent);
    bindPointCoverFallbacks(els.guideContent);
    document.querySelector("#previousPointButton").disabled = state.currentPointIndex === 0;
    document.querySelector("#nextPointButton").textContent = state.currentPointIndex === points.length - 1 ? "Завершить маршрут" : "Следующая точка";
  }

  function completePoint(pointId) {
    if (state.completed.has(pointId)) state.completed.delete(pointId); else state.completed.add(pointId);
    saveProgress();
    renderPoints();
    els.pointDialog.close();
    showToast(state.completed.has(pointId) ? "Точка отмечена пройденной" : "Отметка снята");
  }

  function exportEdits() {
    if (!state.edits.length && !state.routeIssues.length && !state.photoDrafts.length) {
      showToast("Сохранённых предложений пока нет");
      return;
    }
    const payload = {
      project: route.title,
      exportedAt: new Date().toISOString(),
      selectedRoute: { id: state.activeRouteId, title: selectedRoute().title },
      routeGeometryVersion: routeGeometry?.version || null,
      proposals: state.edits,
      routeIssues: state.routeIssues,
      photoDrafts: state.photoDrafts
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kem-route-edits-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function refreshCommunityWorkspace({ seed = false, quiet = false } = {}) {
    if (!community || !state.community.available) return;
    if (!quiet) setSyncStatus("loading", "Синхронизация");
    try {
      if (seed && userIsAuthenticated() && !restrictedEditing()) {
        try {
          await community.seedPoints(pointSeedRecords());
        } catch (seedError) {
          // A failed optional import must not prevent existing shared cards from loading.
          console.error("Initial point import failed", seedError);
          showToast("Не удалось добавить исходные точки; загружаем сохранённые карточки");
        }
      }
      const workspace = await community.fetchWorkspace();
      state.community = community.current();
      applySharedWorkspace(workspace);
      setSyncStatus("online", userIsAuthenticated() ? "Общая карта" : "Онлайн");
    } catch (error) {
      setSyncStatus("error", "Нужна настройка", error.message || "Общая карта пока недоступна");
      console.error("Community workspace refresh failed", error);
      if (!quiet || userIsAuthenticated()) showToast(error.message || "Общая карта пока недоступна");
    }
  }

  function scheduleWorkspaceRefresh() {
    window.clearTimeout(state.workspaceRefreshTimer);
    state.workspaceRefreshTimer = window.setTimeout(() => refreshCommunityWorkspace({ quiet: true }), 450);
  }

  async function initializeCommunity() {
    if (!community) {
      setSyncStatus("local", "Локально");
      return;
    }
    community.on((event, payload) => {
      if (event === "auth") {
        if (state.community?.user?.id !== payload.user?.id) {
          document.querySelectorAll("dialog[open]").forEach(dialog => { if (dialog !== els.authDialog) dialog.close(); });
        }
        state.community = payload;
        renderAuthState();
        renderPlan();
        renderGuide();
        refreshCommunityWorkspace({ seed: payload.authenticated, quiet: true });
      } else if (event === "password-recovery") {
        state.community = payload;
        renderAuthState();
        if (!els.authDialog.open) els.authDialog.showModal();
        showToast("Ссылка подтверждена. Установите новый пароль");
      } else if (event === "workspace") {
        scheduleWorkspaceRefresh();
      } else if (event === "error") {
        setSyncStatus("error", "Ошибка связи", payload.message || "Ошибка общей карты");
        if (userIsAuthenticated()) showToast(payload.message || "Ошибка общей карты");
      }
    });
    try {
      setSyncStatus("loading", "Подключение");
      state.community = await community.init();
      if (new URLSearchParams(window.location.search).get("password-recovery") === "1" && !state.community.authenticated) {
        setPasswordResetStatus("В этой вкладке не удалось подтвердить ссылку восстановления. Введите почту и нажмите «Забыли пароль?», затем откройте самое новое письмо.", "error");
      }
      renderAuthState();
      if (!state.community.available) {
        setSyncStatus("local", "Локально");
        return;
      }
      await refreshCommunityWorkspace({ seed: state.community.authenticated, quiet: true });
      community.subscribeToWorkspace();
    } catch (error) {
      setSyncStatus("error", "Нужна настройка", error.message || "Не удалось подключиться к общей карте");
      console.error("Community workspace failed to initialize", error);
    }
  }

  window.openKemPoint = openPoint;
  window.openKemPhoto = openPhoto;
  window.openKemSharedPoint = openSharedPointEditor;
  window.openKemDraftPoint = openDraftPoint;
  window.deleteKemRouteIssue = deleteRouteIssue;
  window.deleteKemCoordinateDraft = deleteCoordinateDraft;
  window.deleteKemPhotoDraft = deletePhotoDraft;

  document.addEventListener("click", event => {
    const pointCard = event.target.closest("[data-point-id]");
    const editButton = event.target.closest("[data-edit-point]");
    const completeButton = event.target.closest("[data-complete-point]");
    const closeButton = event.target.closest("[data-close-dialog]");
    const filterButton = event.target.closest("[data-filter]");
    const planFilterButton = event.target.closest("[data-plan-filter]");
    const openPlanButton = event.target.closest("[data-open-plan]");
    const photoButton = event.target.closest("[data-photo-id]");
    const addPhotoButton = event.target.closest("[data-add-photo-point]");
    const editVisualButton = event.target.closest("[data-edit-visual-evidence]");
    const deletePhotoButton = event.target.closest("[data-delete-photo-draft]");
    const deleteSharedPhotoButton = event.target.closest("[data-delete-shared-photo]");
    const deleteSharedPointButton = event.target.closest("[data-delete-shared-point]");
    const changeCoverButton = event.target.closest("[data-change-point-cover]");
    const resetCoverButton = event.target.closest("[data-reset-point-cover]");
    const mapProviderButton = event.target.closest("[data-map-provider]");

    if (pointCard) {
      openPoint(pointCard.dataset.pointId);
      els.pointsPanel.classList.remove("is-open");
    }
    if (editButton) openEdit(editButton.dataset.editPoint);
    if (completeButton) completePoint(completeButton.dataset.completePoint);
    if (closeButton) document.querySelector(`#${closeButton.dataset.closeDialog}`).close();
    if (filterButton) {
      state.filter = filterButton.dataset.filter;
      renderFilters();
      renderPoints();
    }
    if (planFilterButton) {
      state.planFilter = planFilterButton.dataset.planFilter;
      renderPlanFilters();
      renderPlan();
    }
    if (openPlanButton) {
      openPoint(openPlanButton.dataset.openPlan);
      document.querySelector(".workspace").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (photoButton) openPhoto(photoButton.dataset.photoId);
    if (addPhotoButton) openPhotoUpload(addPhotoButton.dataset.addPhotoPoint);
    if (editVisualButton) openVisualEditor(editVisualButton.dataset.editVisualEvidence);
    if (deletePhotoButton && window.confirm("Удалить этот черновик фотографии?")) deletePhotoDraft(deletePhotoButton.dataset.deletePhotoDraft);
    if (deleteSharedPhotoButton && window.confirm("Удалить эту фотографию из общей галереи?")) deleteSharedPhoto(deleteSharedPhotoButton.dataset.deleteSharedPhoto);
    if (deleteSharedPointButton && window.confirm("Удалить эту точку из маршрута для всех участников?")) archiveSharedPoint(deleteSharedPointButton.dataset.deleteSharedPoint);
    if (changeCoverButton) changePointCover(changeCoverButton.dataset.changePointCover);
    if (resetCoverButton && window.confirm("Вернуть исходную иллюстрацию этой карточки?")) resetPointCover(resetCoverButton.dataset.resetPointCover);
    if (mapProviderButton) setMapProvider(mapProviderButton.dataset.mapProvider);
  });

  els.routeSelect.addEventListener("change", () => selectRoute(els.routeSelect.value));
  document.querySelector("#startTourButton").addEventListener("click", () => enterGuide(0));
  document.querySelector("#showListButton").addEventListener("click", () => {
    document.querySelector(".workspace").scrollIntoView({ behavior: "smooth" });
    els.pointsPanel.classList.add("is-open");
  });
  document.querySelector("#mapListToggle").addEventListener("click", () => els.pointsPanel.classList.add("is-open"));
  document.querySelector("#closeListButton").addEventListener("click", () => els.pointsPanel.classList.remove("is-open"));
  document.querySelector("#exitGuideButton").addEventListener("click", exitGuide);
  document.querySelector("#previousPointButton").addEventListener("click", () => { state.currentPointIndex -= 1; renderGuide(); });
  document.querySelector("#nextPointButton").addEventListener("click", () => {
    const points = selectedRoutePoints();
    const current = points[state.currentPointIndex];
    if (!current) return;
    state.completed.add(current.id);
    saveProgress();
    renderPoints();
    if (state.currentPointIndex < points.length - 1) {
      state.currentPointIndex += 1;
      renderGuide();
      window.scrollTo({ top: document.querySelector(".workspace").offsetTop, behavior: "smooth" });
    } else {
      exitGuide();
      showToast(`Маршрут «${selectedRoute().title}» завершён — спасибо!`);
    }
  });
  document.querySelectorAll(".segmented__button").forEach(button => button.addEventListener("click", () => button.dataset.view === "guide" ? enterGuide(state.currentPointIndex) : exitGuide()));
  document.querySelector("#aboutButton").addEventListener("click", () => document.querySelector("#aboutDialog").showModal());
  els.accountButton.addEventListener("click", () => {
    renderAuthState();
    els.authDialog.showModal();
  });
  els.syncStatus.addEventListener("click", () => {
    showToast(els.syncStatus.dataset.message || "Состояние общей карты");
  });
  els.authDialog.addEventListener("cancel", event => {
    if (document.body.classList.contains("access-locked")) event.preventDefault();
  });
  els.authDialog.addEventListener("close", () => {
    if (document.body.classList.contains("access-locked")) {
      window.setTimeout(() => { if (!els.authDialog.open) els.authDialog.showModal(); }, 0);
    }
  });
  els.authForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (state.community?.passwordRecovery) {
      document.querySelector("#saveNewPasswordButton").click();
      return;
    }
    const email = document.querySelector("#authEmail").value.trim();
    const password = document.querySelector("#authPassword").value;
    if (!email || !password) {
      showToast("Введите почту и пароль или запросите ссылку на вход");
      return;
    }
    const button = document.querySelector("#signInButton");
    button.disabled = true;
    button.textContent = "Входим…";
    try {
      await community.signIn(email, password);
      state.community = community.current();
      renderAuthState();
      if (els.authDialog.open) els.authDialog.close();
      showToast("Вход выполнен. Открыта общая редакционная карта");
    } catch (error) {
      showToast(error.message || "Не удалось войти");
    } finally {
      button.disabled = false;
      button.textContent = "Войти";
    }
  });
  document.querySelector("#magicLinkButton").addEventListener("click", async () => {
    const email = document.querySelector("#authEmail").value.trim();
    if (!email) {
      showToast("Сначала укажите электронную почту");
      return;
    }
    try {
      await community.sendMagicLink(email);
      setPasswordResetStatus("Ссылка для входа отправлена на почту.", "success");
    } catch (error) {
      showMailRequestError(error, "Не удалось отправить ссылку");
    }
  });
  els.resetPasswordButton.addEventListener("click", async () => {
    const email = document.querySelector("#authEmail").value.trim();
    if (!email) {
      showToast("Сначала укажите электронную почту");
      document.querySelector("#authEmail").focus();
      return;
    }
    const button = els.resetPasswordButton;
    button.disabled = true;
    button.textContent = "Отправляем…";
    setPasswordResetStatus("Запрашиваем письмо для восстановления…");
    try {
      await community.requestPasswordReset(email);
      setPasswordResetStatus("Письмо отправлено. Проверьте входящие и папку «Спам». Повторный запрос будет доступен через минуту.", "success");
      startPasswordResetCooldown();
      showToast("Письмо для восстановления отправлено");
    } catch (error) {
      showMailRequestError(error, "Не удалось отправить письмо");
    } finally {
      updatePasswordResetCooldown();
    }
  });
  document.querySelector("#changeProfilePassword").addEventListener("click", () => community.openPasswordForm());
  document.querySelector("#cancelPasswordChange").addEventListener("click", () => {
    document.querySelector("#newAuthPassword").value = "";
    document.querySelector("#confirmAuthPassword").value = "";
    document.querySelector("#passwordFormStatus").textContent = "";
    community.closePasswordForm();
  });
  document.querySelector("#saveNewPasswordButton").addEventListener("click", async () => {
    const password = document.querySelector("#newAuthPassword").value;
    const confirmation = document.querySelector("#confirmAuthPassword").value;
    if (password.length < 8) {
      document.querySelector("#passwordFormStatus").textContent = "Новый пароль должен содержать не менее 8 символов";
      return;
    }
    if (password !== confirmation) {
      document.querySelector("#passwordFormStatus").textContent = "Пароли не совпадают";
      return;
    }
    const button = document.querySelector("#saveNewPasswordButton");
    button.disabled = true;
    button.textContent = "Сохраняем…";
    try {
      document.querySelector("#passwordFormStatus").textContent = "";
      await community.updatePassword(password);
      state.community = community.current();
      document.querySelector("#newAuthPassword").value = "";
      document.querySelector("#confirmAuthPassword").value = "";
      renderAuthState();
      if (els.authDialog.open) els.authDialog.close();
      showToast("Пароль изменён. Вы вошли в свою учётную запись");
    } catch (error) {
      document.querySelector("#passwordFormStatus").textContent = error.message || "Не удалось изменить пароль";
    } finally {
      button.disabled = false;
      button.textContent = "Сохранить новый пароль";
    }
  });
  document.querySelector("#signOutButton").addEventListener("click", async () => {
    try {
      await community.signOut();
      state.community = community.current();
      renderAuthState();
      if (els.authDialog.open && !document.body.classList.contains("access-locked")) els.authDialog.close();
      showToast("Вы вышли из учётной записи");
    } catch (error) {
      showToast(error.message || "Не удалось выйти");
    }
  });
  document.querySelector("#saveProfileButton").addEventListener("click", async () => {
    const name = document.querySelector("#profileDisplayName").value.trim();
    if (!name) return showToast("Введите имя участника");
    try {
      await community.updateDisplayName(name);
      state.community = community.current();
      renderAuthState();
      showToast("Имя сохранено");
    } catch (error) {
      showToast(error.message || "Не удалось сохранить имя");
    }
  });
  document.querySelector("#addPhotoButton").addEventListener("click", () => openPhotoUpload());
  els.photoFile.addEventListener("change", previewSelectedPhoto);
  document.querySelector("#photosButton").addEventListener("click", () => {
    state.photosVisible = !state.photosVisible;
    if (state.map && state.photoLayer) {
      if (state.photosVisible) state.photoLayer.addTo(state.map); else state.map.removeLayer(state.photoLayer);
    }
    renderYandexObjects();
    const button = document.querySelector("#photosButton");
    button.classList.toggle("is-active", state.photosVisible);
    button.setAttribute("aria-pressed", String(state.photosVisible));
    showToast(state.photosVisible ? "Фотографии показаны на карте" : "Фотографии скрыты");
  });
  document.querySelector("#coordinateModeButton").addEventListener("click", () => setCoordinateMode(!state.coordinateMode));
  document.querySelector("#routeEditButton").addEventListener("click", () => setRouteEditMode(!state.routeEditMode));
  document.querySelector("#routeUndoButton").addEventListener("click", () => {
    state.routeDraft.pop();
    updateRouteEditor();
  });
  document.querySelector("#routeResetButton").addEventListener("click", () => {
    if (!state.routeDraft.length || window.confirm("Удалить все поставленные узлы текущего черновика?")) {
      state.routeDraft = [];
      updateRouteEditor();
    }
  });
  document.querySelector("#routeSaveButton").addEventListener("click", saveSharedRoute);
  document.querySelector("#routeCancelButton").addEventListener("click", () => setRouteEditMode(false));
  document.querySelector("#routeReviewButton").addEventListener("click", () => setRouteReviewMode(!state.routeReviewMode));
  document.querySelector("#locateButton").addEventListener("click", () => {
    showToast("Определяем местоположение…");
    if (!navigator.geolocation) {
      showToast("Этот браузер не поддерживает геолокацию");
      return;
    }
    navigator.geolocation.getCurrentPosition(position => {
      showUserLocation({
        latlng: { lat: position.coords.latitude, lng: position.coords.longitude },
        accuracy: position.coords.accuracy
      });
    }, () => showToast("Не удалось определить местоположение. Проверьте разрешение геолокации."), {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 30000
    });
  });
  document.querySelector("#fitRouteButton").addEventListener("click", fitWholeRoute);
  document.querySelector("#fullscreenMapButton").addEventListener("click", () => toggleMapFullscreen().catch(() => showToast("Не удалось открыть карту на весь экран")));
  document.addEventListener("fullscreenchange", () => {
    const fullscreen = document.fullscreenElement === els.mapPanel;
    document.querySelector("#fullscreenMapButton").classList.toggle("is-active", fullscreen);
    document.querySelector("#fullscreenMapButton").textContent = fullscreen ? "× Закрыть" : "⛶ На весь экран";
    window.setTimeout(() => {
      if (state.mapProvider === "osm") state.map?.invalidateSize();
      else fitYandexRoute();
    }, 80);
  });
  document.querySelector("#exportButton").addEventListener("click", exportEdits);
  document.querySelector("#resetProgressButton").addEventListener("click", () => {
    state.completed.clear();
    saveProgress();
    renderPoints();
    showToast("Прогресс маршрута сброшен");
  });

  els.draftPointForm.addEventListener("submit", event => {
    event.preventDefault();
    const formData = new FormData(els.draftPointForm);
    const draft = state.edits.find(edit => edit.id === formData.get("editId") && edit.field === "new-point");
    if (!draft) return;
    const pointName = String(formData.get("pointName") || "").trim();
    if (!pointName) {
      showToast("Введите название точки");
      return;
    }
    draft.pointName = pointName;
    draft.source = String(formData.get("note") || "").trim();
    draft.author = String(formData.get("author") || "").trim();
    draft.text = `${pointName}: ${draft.coordinates[0].toFixed(6)}, ${draft.coordinates[1].toFixed(6)}`;
    draft.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
    renderCoordinateDrafts();
    renderPhotoLayer();
    renderPhotos();
    els.draftPointDialog.close();
    showToast("Изменения черновика сохранены");
  });

  document.querySelector("#draftPointMaterialButton").addEventListener("click", () => {
    const draft = state.edits.find(edit => edit.id === els.draftPointEditId.value && edit.field === "new-point");
    if (draft) openEdit(draft.pointId);
  });
  document.querySelector("#draftPointPhotoButton").addEventListener("click", () => {
    const draft = state.edits.find(edit => edit.id === els.draftPointEditId.value && edit.field === "new-point");
    if (draft) openPhotoUpload(draft.pointId);
  });
  document.querySelector("#draftPointRelocateButton").addEventListener("click", () => startDraftRelocation(els.draftPointEditId.value));
  document.querySelector("#sharedPointRelocateButton").addEventListener("click", startSharedPointRelocation);
  document.querySelector("#visualAddImage").addEventListener("click", () => addVisualImageRow());
  document.querySelector("#visualAddLink").addEventListener("click", () => addVisualLinkRow());
  els.visualEditorForm.addEventListener("click", event => {
    const remove = event.target.closest("[data-remove-visual-row]");
    if (remove) remove.closest(".visual-editor__item")?.remove();
  });
  els.visualEditorForm.addEventListener("submit", saveVisualEditor);
  els.visualEditorDialog.addEventListener("cancel", event => { if (visualEditorSaving) event.preventDefault(); });
  document.querySelector("#draftPointDeleteButton").addEventListener("click", () => {
    const draft = state.edits.find(edit => edit.id === els.draftPointEditId.value && edit.field === "new-point");
    if (!draft) return;
    const relatedPhotos = state.photoDrafts.filter(photo => photo.pointId === draft.pointId).length;
    const warning = relatedPhotos ? ` Вместе с точкой будут удалены связанные фоточерновики: ${relatedPhotos}.` : "";
    if (window.confirm(`Удалить черновик «${draft.pointName}»?${warning}`)) deleteCoordinateDraft(draft.id);
  });

  els.photoUploadForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (restrictedEditing()) return;
    const formData = new FormData(els.photoUploadForm);
    const file = els.photoFile.files?.[0];
    const point = photoPointDetails(formData.get("pointId"));
    if (!file || !point) {
      showToast("Выберите точку и фотографию");
      return;
    }
    els.savePhotoButton.disabled = true;
    els.savePhotoButton.textContent = "Обрабатываем…";
    try {
      const src = await optimizePhoto(file);
      const draft = {
        id: crypto.randomUUID ? `draft-photo-${crypto.randomUUID()}` : `draft-photo-${Date.now()}`,
        pointId: point.id,
        pointNumber: point.number,
        title: String(formData.get("title") || "").trim(),
        src,
        alt: String(formData.get("title") || "").trim(),
        date: String(formData.get("date") || "Дата уточняется").trim(),
        caption: String(formData.get("caption") || "").trim(),
        author: String(formData.get("author") || "").trim(),
        source: String(formData.get("source") || "Личный материал участника").trim(),
        rightsStatus: "Участник подтвердил авторство или разрешение; требуется проверка редактора",
        originalFileName: file.name,
        createdAt: new Date().toISOString(),
        status: "field-draft",
        isDraft: true
      };
      if (userIsAuthenticated()) {
        const response = await fetch(src);
        const blob = await response.blob();
        const optimizedFile = new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
        await community.uploadPhoto({
          pointId: point.id,
          file: optimizedFile,
          title: draft.title,
          caption: draft.caption,
          shotDate: draft.date,
          author: draft.author,
          source: draft.source,
          rightsStatus: draft.rightsStatus
        });
        await refreshCommunityWorkspace({ quiet: true });
      } else {
        state.photoDrafts.push(draft);
        if (!savePhotoDrafts()) {
          state.photoDrafts.pop();
          throw new Error("На устройстве не хватает места. Сначала выгрузите и удалите старые черновики");
        }
      }
      renderPhotos();
      renderPhotoLayer();
      renderPlan();
      renderYandexObjects();
      els.photoUploadDialog.close();
      els.photoUploadForm.reset();
      els.photoUploadPreview.hidden = true;
      document.querySelector("#photoStories").scrollIntoView({ behavior: "smooth", block: "start" });
      showToast(userIsAuthenticated() ? "Фотография добавлена в общую карту как черновик" : "Фотография сохранена как черновик участника");
    } catch (error) {
      showToast(error.message || "Не удалось сохранить фотографию");
    } finally {
      els.savePhotoButton.disabled = false;
      els.savePhotoButton.textContent = userIsAuthenticated() ? "Добавить в общую карту" : "Сохранить черновик";
    }
  });

  els.sharedPointForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!requireParticipant()) return;
    const formData = new FormData(els.sharedPointForm);
    if (!canEditCard(formData.get("id"))) return;
    const existing = state.sharedPointRecords.find(point => point.id === formData.get("id")) || pointRecordForEditor(formData.get("id"));
    const latitudeText = String(formData.get("lat") || "").trim().replace(",", ".");
    const longitudeText = String(formData.get("lng") || "").trim().replace(",", ".");
    if (Boolean(latitudeText) !== Boolean(longitudeText)) {
      showToast("Укажите и широту, и долготу — либо оставьте оба поля пустыми");
      return;
    }
    const latitude = latitudeText ? Number(latitudeText) : null;
    const longitude = longitudeText ? Number(longitudeText) : null;
    if ((latitudeText && !Number.isFinite(latitude)) || (longitudeText && !Number.isFinite(longitude))) {
      showToast("Проверьте формат координат");
      return;
    }
    const content = existing?.content || {};
    let routeMove = null;
    const originalNumber = String(formData.get("originalRouteNumber") || "");
    if (!restrictedEditing() && originalNumber !== "—") {
      try {
        const requestedNumber = Number(formData.get("routeNumber"));
        if (requestedNumber !== Number(originalNumber)) {
          routeMove = prepareRouteMove(String(formData.get("id")), requestedNumber, String(formData.get("routeId")));
        }
      } catch (error) {
        showToast(error.message);
        return;
      }
    }
    const record = {
      id: String(formData.get("id")),
      route_order: Number(formData.get("routeOrder")) || null,
      chapter: String(formData.get("chapter") || "railway"),
      title: String(formData.get("title") || "").trim(),
      short_title: String(formData.get("shortTitle") || "").trim(),
      latitude,
      longitude,
      coordinate_status: String(formData.get("coordinateStatus") || "needs-check"),
      status: String(formData.get("status") || "research"),
      created_by: existing?.created_by || undefined,
      content: {
        ...content,
        duration: String(formData.get("duration") || "").trim(),
        coordinateNote: String(formData.get("coordinateNote") || "").trim(),
        intro: String(formData.get("intro") || "").trim(),
        facts: String(formData.get("facts") || "").split(/\n+/).map(item => item.trim()).filter(Boolean),
        show: String(formData.get("show") || "").trim(),
        guideText: String(formData.get("guideText") || "").trim(),
        familyQuestion: String(formData.get("familyQuestion") || "").trim(),
        safety: String(formData.get("safety") || "").trim(),
        sources: parseSources(formData.get("sources")),
        researchRevision: researchById.has(String(formData.get("id"))) ? researchLibrary.revision : content.researchRevision || ""
      }
    };
    const isLocalDraft = state.edits.some(edit => edit.field === "new-point" && edit.pointId === record.id);
    els.sharedPointSaveButton.disabled = true;
    els.sharedPointSaveButton.textContent = "Сохраняем…";
    try {
      await community.savePoint(record, routeMove);
      if (isLocalDraft) {
        state.edits = state.edits.filter(edit => !(edit.field === "new-point" && edit.pointId === record.id));
        localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
      }
      await refreshCommunityWorkspace({ quiet: true });
      els.sharedPointDialog.close();
      showToast(routeMove ? "Точка и новый порядок маршрута сохранены для всех" : isLocalDraft ? "Черновик перенесён в общую карту и сохранён" : "Точка сохранена в общей карте");
    } catch (error) {
      showToast(error.message || "Не удалось сохранить точку");
    } finally {
      els.sharedPointSaveButton.disabled = false;
      els.sharedPointSaveButton.textContent = "Сохранить для всех";
    }
  });

  els.editForm.addEventListener("submit", event => {
    event.preventDefault();
    const formData = new FormData(els.editForm);
    state.edits.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `edit-${Date.now()}`,
      pointId: formData.get("pointId"),
      pointName: formData.get("pointName"),
      field: formData.get("field"),
      text: formData.get("text"),
      source: formData.get("source"),
      author: formData.get("author"),
      createdAt: new Date().toISOString(),
      status: "draft"
    });
    localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
    els.editDialog.close();
    showToast("Предложение сохранено на этом устройстве");
  });

  els.coordinateForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (restrictedEditing()) return;
    const formData = new FormData(els.coordinateForm);
    const isNewPoint = formData.get("pointId") === "__new__";
    const planned = isNewPoint ? null : route.plannedPoints.find(point => point.id === formData.get("pointId"));
    const proposalId = crypto.randomUUID ? crypto.randomUUID() : `coordinate-${Date.now()}`;
    const pointName = isNewPoint ? String(formData.get("newPointName") || "").trim() : (planned ? planned.title : formData.get("pointId"));
    if (isNewPoint && !pointName) {
      showToast("Введите название новой точки");
      els.coordinateNewPointName.focus();
      return;
    }
    if (userIsAuthenticated()) {
      const submitButton = els.coordinateForm.querySelector('button[type="submit"]');
      submitButton.disabled = true;
      submitButton.textContent = "Сохраняем…";
      try {
        const pointId = isNewPoint
          ? `point-${Date.now()}-${pointName.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "new"}`
          : String(formData.get("pointId"));
        const existing = isNewPoint ? null : pointRecordForEditor(pointId);
        const maxOrder = route.plannedPoints.reduce((maximum, point) => Math.max(maximum, Number(point.number) || 0), 0);
        const note = String(formData.get("note") || "").trim();
        await community.savePoint({
          id: pointId,
          route_order: existing?.route_order || maxOrder + 1,
          chapter: existing?.chapter || "railway",
          title: pointName,
          short_title: existing?.short_title || pointName,
          latitude: Number(formData.get("lat")),
          longitude: Number(formData.get("lng")),
          coordinate_status: "needs-check",
          status: existing?.status || "draft",
          created_by: existing?.created_by || undefined,
          content: {
            ...(existing?.content || {}),
            coordinateNote: note || existing?.content?.coordinateNote || "Новая координата участника; требуется полевая проверка."
          }
        });
        state.coordinatePreview = null;
        if (state.coordinateMarker) {
          state.coordinateMarker.remove();
          state.coordinateMarker = null;
        }
        await refreshCommunityWorkspace({ quiet: true });
        els.coordinateDialog.close();
        els.coordinateForm.reset();
        updateCoordinatePointMode();
        showToast(isNewPoint ? "Новая точка добавлена в общую карту" : "Координата обновлена для всех участников");
      } catch (error) {
        showToast(error.message || "Не удалось сохранить координату");
      } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Сохранить координату";
      }
      return;
    }
    state.edits.push({
      id: proposalId,
      pointId: isNewPoint ? `new-${proposalId}` : formData.get("pointId"),
      pointName,
      field: isNewPoint ? "new-point" : "coordinate",
      text: isNewPoint ? `${pointName}: ${formData.get("lat")}, ${formData.get("lng")}` : `${formData.get("lat")}, ${formData.get("lng")}`,
      coordinates: [Number(formData.get("lat")), Number(formData.get("lng"))],
      source: formData.get("note"),
      author: formData.get("author"),
      createdAt: new Date().toISOString(),
      status: "field-draft"
    });
    localStorage.setItem(STORAGE_EDITS, JSON.stringify(state.edits));
    if (state.coordinateMarker) {
      state.coordinateMarker.remove();
      state.coordinateMarker = null;
    }
    state.coordinatePreview = null;
    renderCoordinateDrafts();
    els.coordinateDialog.close();
    els.coordinateForm.reset();
    updateCoordinatePointMode();
    showToast(isNewPoint ? "Новая точка сохранена как черновик" : "Координата сохранена как редакционный черновик");
  });

  els.coordinateDialog.addEventListener("close", () => {
    if (state.coordinateMarker) {
      state.coordinateMarker.remove();
      state.coordinateMarker = null;
    }
    state.coordinatePreview = null;
    renderYandexObjects();
  });

  els.routeIssueForm.addEventListener("submit", event => {
    event.preventDefault();
    const formData = new FormData(els.routeIssueForm);
    state.routeIssues.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `route-issue-${Date.now()}`,
      routeId: state.activeRouteId,
      type: formData.get("type"),
      detail: formData.get("detail"),
      coordinates: [Number(formData.get("lat")), Number(formData.get("lng"))],
      author: formData.get("author"),
      createdAt: new Date().toISOString(),
      status: "field-draft"
    });
    saveRouteIssues();
    els.routeIssueDialog.close();
    els.routeIssueForm.reset();
    showToast("Замечание появилось на карте и сохранено на этом устройстве");
  });

  document.querySelector("#sharedPointChapter").innerHTML = route.chapters.map(chapter => `<option value="${escapeHtml(chapter.id)}">${escapeHtml(chapter.title)}</option>`).join("");
  renderCoordinatePointOptions();
  document.querySelector("#coordinatePoint").addEventListener("change", updateCoordinatePointMode);

  renderAuthState();
  initializeCommunity();
  updatePasswordResetCooldown();

  state.routeCoordinates = selectedRouteGeometry();
  renderRouteChooser();
  renderFilters();
  renderPoints();
  renderPlanFilters();
  renderPlan();
  renderPhotos();
  updateProgress();
  renderRouteIssues();
  renderCoordinateDrafts();
  initMap();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js?v=20261115-routes-4", { updateViaCache: "none" })
        .then(registration => registration.update())
        .catch(() => {});
    });
  }
})();