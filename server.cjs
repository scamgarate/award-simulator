const http = require("http");
const os = require("os");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");
const { databasePath: DATABASE_PATH, nomineePhotoDir: NOMINEE_PHOTO_DIR, audioDir: AUDIO_DIR, brandingDir: BRANDING_DIR } = require("./storage.cjs");

const PORT = 3001;

const IS_DESKTOP = process.env.AWARD_SIMULATOR_DESKTOP === "1";
const FRONTEND_PORT = IS_DESKTOP ? PORT : 5173;
const DIST_DIR = path.join(__dirname, "dist");
const VOTING_DURATION_SECONDS = 20;
const PRESENTER_ROOM = "presenters";
const AUDIENCE_ROOM = "audience";
const presenterPin = String(crypto.randomInt(100000, 1000000));
// Tokens temporales para restaurar la sesión privada del presentador tras bloqueos/reconexiones.
// Se invalidan al apagar/reiniciar Node para conservar el acceso protegido por PIN.
const presenterSessionTokens = new Set();
let Database;
try {
  Database = require("better-sqlite3");
} catch (error) {
  console.error("\n[DB] Falta instalar better-sqlite3.");
  console.error("Ejecuta: npm install better-sqlite3@13.2.0\n");
  process.exit(1);
}

const db = new Database(DATABASE_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS nominees (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    photo_path TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS nominee_categories (
    nominee_id TEXT NOT NULL REFERENCES nominees(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    PRIMARY KEY (nominee_id, category_id)
  );

  CREATE INDEX IF NOT EXISTS idx_nominee_categories_category
    ON nominee_categories(category_id);

  CREATE TABLE IF NOT EXISTS audio_assets (
    asset_key TEXT PRIMARY KEY,
    category_id TEXT,
    file_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS audio_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    music_volume REAL NOT NULL DEFAULT 0.38,
    effects_volume REAL NOT NULL DEFAULT 0.82,
    master_volume REAL NOT NULL DEFAULT 1.0,
    muted INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS ceremony_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    awards_name TEXT NOT NULL DEFAULT 'Bienestar Awards',
    organization TEXT NOT NULL DEFAULT '',
    tagline TEXT NOT NULL DEFAULT 'Una noche para celebrar lo mejor.',
    primary_color TEXT NOT NULL DEFAULT '#D8B66D',
    secondary_color TEXT NOT NULL DEFAULT '#F2D99B',
    background_color TEXT NOT NULL DEFAULT '#11100D',
    logo_file_name TEXT
  );

  INSERT OR IGNORE INTO ceremony_settings
    (id, awards_name, organization, tagline, primary_color, secondary_color, background_color, logo_file_name)
  VALUES
    (1, 'Bienestar Awards', '', 'Una noche para celebrar lo mejor.', '#D8B66D', '#F2D99B', '#11100D', NULL);
`);

// Migración compatible: agrega el volumen general sin borrar ajustes anteriores.
const audioSettingsColumns = db.prepare("PRAGMA table_info(audio_settings)").all().map((column) => column.name);
if (!audioSettingsColumns.includes("master_volume")) {
  db.exec("ALTER TABLE audio_settings ADD COLUMN master_volume REAL NOT NULL DEFAULT 1.0");
}
db.prepare(`INSERT OR IGNORE INTO audio_settings (id, music_volume, effects_volume, master_volume, muted)
  VALUES (1, 0.38, 0.82, 1.0, 0)`).run();

let hostSocketId = null;
let latestData = { categories: [], nominees: [] };
let latestPresentation = {
  ceremony: false,
  ceremonyId: "",
  scene: "welcome",
  categoryIndex: 0,
  categoryId: null,
  visibleNomineeCount: 0,
  seconds: 0,
  previewWinnerId: "",
  confirmedWinnerId: "",
};

// Los votos se mantienen en memoria durante la sesión del servidor.
// La clave externa es el ID de categoría y la interna es el identificador
// persistente del navegador/teléfono del asistente.
const votesByCategory = new Map();
let activeVoting = {
  categoryId: null,
  isOpen: false,
  openedAt: null,
  closesAt: null,
  timer: null,
};

const httpServer = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (requestUrl.pathname === "/health") {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({
      ok: true,
      hostConnected: Boolean(hostSocketId),
      audienceConnected: io.engine.clientsCount,
      votingOpen: isVotingOpen(),
      storage: "sqlite",
      categories: db.prepare("SELECT COUNT(*) AS count FROM categories").get().count,
      nominees: db.prepare("SELECT COUNT(*) AS count FROM nominees").get().count,
    }));
    return;
  }

  if (requestUrl.pathname.startsWith("/uploads/audio/")) {
    const requestedName = path.basename(decodeURIComponent(requestUrl.pathname.slice("/uploads/audio/".length)));
    if (!requestedName || requestedName !== path.basename(requestedName) || !/^[a-zA-Z0-9._-]+$/.test(requestedName)) {
      response.writeHead(400);
      response.end("Nombre de archivo no válido");
      return;
    }

    const audioPath = path.join(AUDIO_DIR, requestedName);
    const audioRecord = db.prepare("SELECT mime_type FROM audio_assets WHERE file_name = ? LIMIT 1").get(requestedName);
    if (!audioRecord || !fs.existsSync(audioPath) || !fs.statSync(audioPath).isFile()) {
      response.writeHead(404);
      response.end("Audio no encontrado");
      return;
    }

    response.writeHead(200, {
      "Content-Type": audioRecord.mime_type,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
    });
    fs.createReadStream(audioPath).pipe(response);
    return;
  }

  if (requestUrl.pathname.startsWith("/uploads/branding/")) {
    const requestedName = path.basename(decodeURIComponent(requestUrl.pathname.slice("/uploads/branding/".length)));
    if (!requestedName || requestedName !== path.basename(requestedName) || !/^[a-zA-Z0-9._-]+$/.test(requestedName)) {
      response.writeHead(400);
      response.end("Nombre de archivo no válido");
      return;
    }

    const logoPath = path.join(BRANDING_DIR, requestedName);
    const logoRecord = db.prepare("SELECT logo_file_name FROM ceremony_settings WHERE id = 1").get();
    if (!logoRecord || logoRecord.logo_file_name !== requestedName || !fs.existsSync(logoPath) || !fs.statSync(logoPath).isFile()) {
      response.writeHead(404);
      response.end("Logotipo no encontrado");
      return;
    }

    const extension = path.extname(requestedName).toLowerCase();
    const contentTypes = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
    response.writeHead(200, {
      "Content-Type": contentTypes[extension] || "application/octet-stream",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(logoPath).pipe(response);
    return;
  }

  if (requestUrl.pathname.startsWith("/uploads/nominees/")) {
    const requestedName = path.basename(decodeURIComponent(requestUrl.pathname.slice("/uploads/nominees/".length)));
    if (!requestedName || requestedName !== path.basename(requestedName) || !/^[a-zA-Z0-9._-]+$/.test(requestedName)) {
      response.writeHead(400);
      response.end("Nombre de archivo no válido");
      return;
    }

    const imagePath = path.join(NOMINEE_PHOTO_DIR, requestedName);
    if (!fs.existsSync(imagePath) || !fs.statSync(imagePath).isFile()) {
      response.writeHead(404);
      response.end("Fotografía no encontrada");
      return;
    }

    const extension = path.extname(requestedName).toLowerCase();
    const contentTypes = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".bmp": "image/bmp",
      ".avif": "image/avif",
      ".svg": "image/svg+xml",
    };
    response.writeHead(200, {
      "Content-Type": contentTypes[extension] || "application/octet-stream",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(imagePath).pipe(response);
    return;
  }

    // En modo escritorio servimos la interfaz React compilada por Vite.
  if (
    IS_DESKTOP &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    let decodedPath;

    try {
      decodedPath = decodeURIComponent(requestUrl.pathname);
    } catch {
      response.writeHead(400);
      response.end("Ruta no válida");
      return;
    }

    const requestedFilePath = path.resolve(
      DIST_DIR,
      `.${decodedPath}`
    );

    // Evitar que una petición pueda salir de la carpeta dist.
    const relativePath = path.relative(DIST_DIR, requestedFilePath);

    if (
      relativePath === ".." ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      response.writeHead(403);
      response.end("Acceso denegado");
      return;
    }

    let filePath = requestedFilePath;

    // Rutas de la aplicación React.
    const spaRoutes = ["/", "/control", "/votar"];

    if (spaRoutes.includes(decodedPath)) {
      filePath = path.join(DIST_DIR, "index.html");
    }

    if (
      !fs.existsSync(filePath) ||
      !fs.statSync(filePath).isFile()
    ) {
      response.writeHead(404);
      response.end("Archivo no encontrado");
      return;
    }

    const extension = path.extname(filePath).toLowerCase();

    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".mjs": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".avif": "image/avif",
      ".ico": "image/x-icon",
      ".woff": "font/woff",
      ".woff2": "font/woff2",
      ".ttf": "font/ttf",
      ".otf": "font/otf",
    };

    const contentType =
      contentTypes[extension] || "application/octet-stream";

    const fileStats = fs.statSync(filePath);

    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": fileStats.size,
      "Cache-Control":
        extension === ".html"
          ? "no-cache"
          : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });

    if (request.method === "HEAD") {
      response.end();
      return;
    }

    fs.createReadStream(filePath).pipe(response);
    return;
  }

  response.writeHead(404, {
    "Content-Type": "text/plain; charset=utf-8",
  });

  response.end("Award Simulator - servidor local");
});

const io = new Server(httpServer, {
  cors: { origin: true, methods: ["GET", "POST"] },
  maxHttpBufferSize: 32 * 1024 * 1024,
});

function getLocalIPv4() {
  const interfaces = os.networkInterfaces();
  const preferredAddresses = [];
  const otherAddresses = [];

  for (const [interfaceName, records] of Object.entries(interfaces)) {
    for (const info of records || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      const candidate = { address: info.address, interfaceName };
      if (/wi-?fi|wlan|wireless/i.test(interfaceName)) preferredAddresses.push(candidate);
      else otherAddresses.push(candidate);
    }
  }

  const addresses = [...preferredAddresses, ...otherAddresses];
  const isPrivate = (ip) => ip.startsWith("192.168.")
    || ip.startsWith("10.")
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

  return addresses.find((item) => isPrivate(item.address))?.address
    || addresses[0]?.address
    || null;
}

function restoreIdType(value) {
  const stringValue = String(value);
  return /^-?\d+$/.test(stringValue) ? Number(stringValue) : stringValue;
}

function getPhotoUrl(photoPath) {
  if (!photoPath) return "";
  const fileName = path.basename(String(photoPath));
  const ip = getLocalIPv4() || "localhost";
  return `http://${ip}:${PORT}/uploads/nominees/${encodeURIComponent(fileName)}`;
}

function getAudioUrl(fileName) {
  const ip = getLocalIPv4() || "localhost";
  return `http://${ip}:${PORT}/uploads/audio/${encodeURIComponent(fileName)}`;
}

function getBrandingLogoUrl(fileName) {
  if (!fileName) return "";
  const ip = getLocalIPv4() || "localhost";
  return `http://${ip}:${PORT}/uploads/branding/${encodeURIComponent(fileName)}`;
}

function loadCeremonySettings() {
  const row = db.prepare("SELECT awards_name, organization, tagline, primary_color, secondary_color, background_color, logo_file_name FROM ceremony_settings WHERE id = 1").get();
  return {
    awardsName: row?.awards_name || "Bienestar Awards",
    organization: row?.organization || "",
    tagline: row?.tagline || "Una noche para celebrar lo mejor.",
    primaryColor: row?.primary_color || "#D8B66D",
    secondaryColor: row?.secondary_color || "#F2D99B",
    backgroundColor: row?.background_color || "#11100D",
    logoUrl: getBrandingLogoUrl(row?.logo_file_name || ""),
  };
}

function saveCeremonySettings(payload = {}) {
  const current = db.prepare("SELECT logo_file_name FROM ceremony_settings WHERE id = 1").get();
  let logoFileName = current?.logo_file_name || null;
  let newLogoPath = "";

  if (payload.removeLogo === true) logoFileName = null;

  if (typeof payload.logoDataUrl === "string" && payload.logoDataUrl) {
    const match = payload.logoDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("El logotipo debe ser una imagen PNG, JPG o WebP válida.");
    const mimeType = match[1].toLowerCase();
    const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
    if (!buffer.length || buffer.length > 1024 * 1024) throw new Error("El logotipo debe pesar como máximo 1 MB.");
    const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "webp";
    logoFileName = `ceremony-logo-${crypto.randomUUID()}.${extension}`;
    newLogoPath = path.join(BRANDING_DIR, logoFileName);
    fs.writeFileSync(newLogoPath, buffer, { flag: "wx" });
  }

  const cleanText = (value, maxLength) => String(value ?? "").trim().slice(0, maxLength);
  const cleanColor = (value, fallback) => /^#[0-9A-Fa-f]{6}$/.test(String(value || "")) ? String(value).toUpperCase() : fallback;
  const awardsName = cleanText(payload.awardsName, 80) || "Mis premios";
  const organization = cleanText(payload.organization, 80);
  const tagline = cleanText(payload.tagline, 160);
  const primaryColor = cleanColor(payload.primaryColor, "#D8B66D");
  const secondaryColor = cleanColor(payload.secondaryColor, "#F2D99B");
  const backgroundColor = cleanColor(payload.backgroundColor, "#11100D");

  try {
    db.prepare(`UPDATE ceremony_settings
      SET awards_name = ?, organization = ?, tagline = ?, primary_color = ?, secondary_color = ?, background_color = ?, logo_file_name = ?
      WHERE id = 1`).run(awardsName, organization, tagline, primaryColor, secondaryColor, backgroundColor, logoFileName);
  } catch (error) {
    if (newLogoPath && fs.existsSync(newLogoPath)) fs.unlinkSync(newLogoPath);
    throw error;
  }

  const previousLogo = current?.logo_file_name || null;
  if (previousLogo && previousLogo !== logoFileName) {
    try { fs.unlinkSync(path.join(BRANDING_DIR, previousLogo)); }
    catch (error) { console.warn(`[BRANDING] No se pudo eliminar el logotipo anterior: ${error.message}`); }
  }
  return loadCeremonySettings();
}

function loadAudioConfig() {
  const assets = {
    ceremony: null,
    voting: null,
    victory: null,
    victorySongs: [],
    drumroll: null,
    applause: null,
    whistles: null,
  };
  const rows = db.prepare("SELECT asset_key, category_id, file_name, original_name, mime_type FROM audio_assets").all();

  for (const row of rows) {
    const asset = {
      key: row.asset_key,
      fileName: row.original_name,
      mimeType: row.mime_type,
      url: getAudioUrl(row.file_name),
    };

    if (row.category_id != null) continue;
    if (row.asset_key === "victory" || /^victory_[2-5]$/.test(row.asset_key)) {
      assets.victorySongs.push({ ...asset, slot: row.asset_key === "victory" ? 1 : Number(row.asset_key.slice(-1)) });
    } else if (Object.hasOwn(assets, row.asset_key) && row.asset_key !== "victorySongs") {
      assets[row.asset_key] = asset;
    }
  }

  assets.victorySongs.sort((a, b) => a.slot - b.slot);
  // Compatibilidad con la versión anterior: victory sigue apuntando a la primera canción.
  assets.victory = assets.victorySongs[0] || null;

  const settings = db.prepare("SELECT music_volume, effects_volume, master_volume, muted FROM audio_settings WHERE id = 1").get();
  return {
    assets,
    settings: {
      musicVolume: Number(settings?.music_volume ?? 0.38),
      effectsVolume: Number(settings?.effects_volume ?? 0.82),
      masterVolume: Number(settings?.master_volume ?? 1.0),
      muted: Boolean(settings?.muted),
    },
  };
}

function getAudioAssetKeyDetails(assetKey) {
  const key = String(assetKey || "").trim();
  if (["ceremony", "voting", "victory", "victory_2", "victory_3", "victory_4", "victory_5", "drumroll", "applause", "whistles"].includes(key)) {
    return { key, categoryId: null };
  }
  return null;
}

function cleanUnusedAudioFiles() {
  const referenced = new Set(db.prepare("SELECT file_name FROM audio_assets").all().map((row) => row.file_name));
  for (const fileName of fs.readdirSync(AUDIO_DIR)) {
    if (!referenced.has(fileName)) {
      try { fs.unlinkSync(path.join(AUDIO_DIR, fileName)); }
      catch (error) { console.warn(`[AUDIO] No se pudo limpiar ${fileName}: ${error.message}`); }
    }
  }
}

function publishAudioConfig(includePresenterSnapshot = true) {
  const config = loadAudioConfig();
  if (hostSocketId) io.to(hostSocketId).emit("host:audio-config", config);
  io.to(PRESENTER_ROOM).emit("presenter:audio-config", config);
  if (includePresenterSnapshot) publishPresenterSnapshot(true);
  return config;
}

function publishCeremonySettings() {
  const settings = loadCeremonySettings();
  if (hostSocketId) io.to(hostSocketId).emit("host:ceremony-settings-updated", settings);
  publishPresenterSnapshot(true);
  publishAudienceStates(true);
  return settings;
}

function photoPathFromExistingValue(photoValue) {
  if (!photoValue) return null;
  try {
    if (/^https?:\/\//i.test(photoValue)) {
      const parsed = new URL(photoValue);
      if (!parsed.pathname.startsWith("/uploads/nominees/")) return null;
      const fileName = path.basename(decodeURIComponent(parsed.pathname.slice("/uploads/nominees/".length)));
      if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) return null;
      const absolutePath = path.join(NOMINEE_PHOTO_DIR, fileName);
      return fs.existsSync(absolutePath) ? path.posix.join("uploads", "nominees", fileName) : null;
    }

    const normalized = String(photoValue).replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized.startsWith("uploads/nominees/")) return null;
    const fileName = path.basename(normalized);
    if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) return null;
    return fs.existsSync(path.join(NOMINEE_PHOTO_DIR, fileName))
      ? path.posix.join("uploads", "nominees", fileName)
      : null;
  } catch {
    return null;
  }
}

function storeNomineePhoto(photoValue, nomineeId) {
  if (!photoValue) return null;

  if (typeof photoValue === "string" && photoValue.startsWith("data:")) {
    const match = photoValue.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif|bmp|avif|svg\+xml));base64,([a-zA-Z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error(`La fotografía del nominado ${nomineeId} tiene un formato no permitido.`);

    const mimeType = match[1].toLowerCase();
    const extensions = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
      "image/bmp": "bmp",
      "image/avif": "avif",
      "image/svg+xml": "svg",
    };
    const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
    if (buffer.length > 2 * 1024 * 1024) {
      throw new Error(`La fotografía del nominado ${nomineeId} supera el límite de 2 MB.`);
    }
    if (!buffer.length) throw new Error(`La fotografía del nominado ${nomineeId} está vacía.`);

    const safeId = String(nomineeId).replace(/[^a-zA-Z0-9_-]/g, "_");
    const fileName = `nominee-${safeId}-${crypto.randomUUID()}.${extensions[mimeType]}`;
    fs.writeFileSync(path.join(NOMINEE_PHOTO_DIR, fileName), buffer, { flag: "wx" });
    return path.posix.join("uploads", "nominees", fileName);
  }

  return photoPathFromExistingValue(photoValue);
}

function loadPersistentData() {
  const categories = db.prepare(
    "SELECT id, name, description FROM categories ORDER BY sort_order ASC, rowid ASC"
  ).all().map((row) => ({
    id: restoreIdType(row.id),
    name: row.name,
    description: row.description || "",
  }));

  const nomineeRows = db.prepare(
    "SELECT id, name, description, photo_path FROM nominees ORDER BY sort_order ASC, rowid ASC"
  ).all();
  const relationRows = db.prepare(
    "SELECT nominee_id, category_id FROM nominee_categories ORDER BY rowid ASC"
  ).all();
  const categoryIdsByNominee = new Map();
  for (const relation of relationRows) {
    const key = String(relation.nominee_id);
    if (!categoryIdsByNominee.has(key)) categoryIdsByNominee.set(key, []);
    categoryIdsByNominee.get(key).push(restoreIdType(relation.category_id));
  }

  const nominees = nomineeRows.map((row) => ({
    id: restoreIdType(row.id),
    name: row.name,
    description: row.description || "",
    categoryIds: categoryIdsByNominee.get(String(row.id)) || [],
    photo: getPhotoUrl(row.photo_path),
  }));

  return { categories, nominees };
}

function removeUnusedNomineePhotos() {
  const referenced = new Set(
    db.prepare("SELECT photo_path FROM nominees WHERE photo_path IS NOT NULL").all()
      .map((row) => path.basename(row.photo_path))
  );
  for (const fileName of fs.readdirSync(NOMINEE_PHOTO_DIR)) {
    if (!referenced.has(fileName)) {
      try {
        fs.unlinkSync(path.join(NOMINEE_PHOTO_DIR, fileName));
      } catch (error) {
        console.warn(`[DB] No se pudo limpiar la fotografía ${fileName}: ${error.message}`);
      }
    }
  }
}

const upsertCategory = db.prepare(`
  INSERT INTO categories (id, name, description, sort_order)
  VALUES (@id, @name, @description, @sort_order)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order
`);

const upsertNominee = db.prepare(`
  INSERT INTO nominees (id, name, description, photo_path, sort_order)
  VALUES (@id, @name, @description, @photo_path, @sort_order)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    description = excluded.description,
    photo_path = excluded.photo_path,
    sort_order = excluded.sort_order
`);

const clearNomineeCategories = db.prepare("DELETE FROM nominee_categories");
const insertNomineeCategory = db.prepare(
  "INSERT OR IGNORE INTO nominee_categories (nominee_id, category_id) VALUES (?, ?)"
);

function deleteRowsNotIn(tableName, ids) {
  // tableName solo se llama con nombres constantes definidos en el servidor.
  if (!ids.length) {
    db.prepare(`DELETE FROM ${tableName}`).run();
    return;
  }
  const placeholders = ids.map(() => "?").join(", ");
  db.prepare(`DELETE FROM ${tableName} WHERE id NOT IN (${placeholders})`).run(...ids);
}

function savePersistentData(data = {}) {
  const rawCategories = Array.isArray(data.categories) ? data.categories : [];
  const categoryRecords = rawCategories
    .filter((category) => category && category.id != null && String(category.name || "").trim())
    .map((category, index) => ({
      id: String(category.id),
      name: String(category.name).trim().slice(0, 120),
      description: String(category.description || "").trim().slice(0, 500),
      sort_order: index,
    }));
  const validCategoryIds = new Set(categoryRecords.map((category) => category.id));

  const rawNominees = Array.isArray(data.nominees) ? data.nominees : [];
  const nomineeRecords = [];

  for (let index = 0; index < rawNominees.length; index += 1) {
    const nominee = rawNominees[index];
    if (!nominee || nominee.id == null || !String(nominee.name || "").trim()) continue;
    const legacyCategoryIds = nominee.categoryId != null ? [nominee.categoryId] : [];
    const categoryIds = [...new Set(
      (Array.isArray(nominee.categoryIds) ? nominee.categoryIds : legacyCategoryIds)
        .map((id) => String(id))
        .filter((id) => validCategoryIds.has(id))
    )];
    if (!categoryIds.length) continue;

    const photoPath = storeNomineePhoto(nominee.photo || "", nominee.id);
    nomineeRecords.push({
      id: String(nominee.id),
      name: String(nominee.name).trim().slice(0, 120),
      description: String(nominee.description || "").trim().slice(0, 1000),
      photo_path: photoPath,
      sort_order: index,
      categoryIds,
    });
  }

  const persistTransaction = db.transaction(() => {
    categoryRecords.forEach((category) => upsertCategory.run(category));
    nomineeRecords.forEach((nominee) => upsertNominee.run({
      id: nominee.id,
      name: nominee.name,
      description: nominee.description,
      photo_path: nominee.photo_path,
      sort_order: nominee.sort_order,
    }));

    clearNomineeCategories.run();
    for (const nominee of nomineeRecords) {
      for (const categoryId of nominee.categoryIds) {
        insertNomineeCategory.run(nominee.id, categoryId);
      }
    }

    deleteRowsNotIn("nominees", nomineeRecords.map((nominee) => nominee.id));
    deleteRowsNotIn("categories", categoryRecords.map((category) => category.id));
    if (validCategoryIds.size) {
      const validIds = [...validCategoryIds];
      const placeholders = validIds.map(() => "?").join(", ");
      db.prepare(`DELETE FROM audio_assets WHERE category_id IS NOT NULL AND category_id NOT IN (${placeholders})`).run(...validIds);
    } else {
      db.prepare("DELETE FROM audio_assets WHERE category_id IS NOT NULL").run();
    }
  });

  try {
    persistTransaction();
  } catch (error) {
    // No borramos archivos nuevos aquí; se limpian al sincronizar con la DB
    // cuando la transacción haya confirmado qué fotografías están referenciadas.
    throw error;
  }

  removeUnusedNomineePhotos();
  cleanUnusedAudioFiles();
  return loadPersistentData();
}

// Carga los registros permanentes antes de aceptar conexiones.
latestData = loadPersistentData();
console.log(`[DB] SQLite listo: ${DATABASE_PATH}`);

function isVotingOpen() {
  return Boolean(
    activeVoting.isOpen
    && activeVoting.categoryId === latestPresentation.categoryId
    && activeVoting.closesAt
    && Date.now() < activeVoting.closesAt
  );
}

function getCategoryById(categoryId) {
  return latestData.categories.find((category) => String(category.id) === String(categoryId)) || null;
}

function nomineeBelongsToCategory(nominee, categoryId) {
  const assignedIds = Array.isArray(nominee?.categoryIds)
    ? nominee.categoryIds
    : nominee?.categoryId != null
      ? [nominee.categoryId]
      : [];

  return assignedIds.some((assignedId) => String(assignedId) === String(categoryId));
}

function getNomineesForCategory(categoryId) {
  return latestData.nominees.filter((nominee) => nomineeBelongsToCategory(nominee, categoryId));
}

function getVoteKey(categoryId, ceremonyId = latestPresentation.ceremonyId) {
  return `${String(ceremonyId || "no-session")}::${String(categoryId)}`;
}

function getVotesForCategory(categoryId, ceremonyId = latestPresentation.ceremonyId) {
  const voteKey = getVoteKey(categoryId, ceremonyId);
  if (!votesByCategory.has(voteKey)) votesByCategory.set(voteKey, new Map());
  return votesByCategory.get(voteKey);
}

function getPresenterVoteSummary(categoryId = latestPresentation.categoryId, ceremonyId = latestPresentation.ceremonyId) {
  if (categoryId == null) {
    return {
      categoryId: null,
      totalVotes: 0,
      nominees: [],
      leaders: [],
      suggestedWinnerId: "",
      isTie: false,
      votingOpen: false,
      seconds: 0,
    };
  }

  const nomineeVotes = getVotesForCategory(categoryId, ceremonyId);
  const nominees = getNomineesForCategory(categoryId).map((nominee) => ({
    id: String(nominee.id),
    name: nominee.name,
    photo: nominee.photo || "",
    count: 0,
  }));
  const counts = new Map(nominees.map((nominee) => [nominee.id, nominee]));

  for (const vote of nomineeVotes.values()) {
    const nominee = counts.get(String(vote.nomineeId));
    if (nominee) nominee.count += 1;
  }

  const totalVotes = nomineeVotes.size;
  const highestCount = nominees.reduce((max, nominee) => Math.max(max, nominee.count), 0);
  const leaders = highestCount > 0
    ? nominees.filter((nominee) => nominee.count === highestCount)
    : [];

  return {
    categoryId,
    totalVotes,
    nominees,
    leaders: leaders.map((nominee) => nominee.id),
    suggestedWinnerId: leaders.length === 1 ? leaders[0].id : "",
    isTie: leaders.length > 1,
    votingOpen: isVotingOpen(),
    seconds: isVotingOpen() ? Math.max(0, Math.ceil((activeVoting.closesAt - Date.now()) / 1000)) : 0,
  };
}

function emitPresenterVoteSummary() {
  io.to(PRESENTER_ROOM).emit("presenter:votes", getPresenterVoteSummary());
}

function closeActiveVoting(reason = "closed") {
  if (activeVoting.timer) clearTimeout(activeVoting.timer);
  const wasOpen = activeVoting.isOpen;
  const categoryId = activeVoting.categoryId;
  activeVoting = {
    categoryId,
    isOpen: false,
    openedAt: activeVoting.openedAt,
    closesAt: activeVoting.closesAt,
    timer: null,
  };

  if (wasOpen) {
    if (reason === "timeout" && hostSocketId) {
      io.to(hostSocketId).emit("host:voting-expired", { categoryId });
    }
    publishAudienceStates(false);
    emitPresenterVoteSummary();
    console.log(`[VOTING] Cerrada categoría ${categoryId} (${reason})`);
  }
}

function openVoting(categoryId) {
  if (activeVoting.timer) clearTimeout(activeVoting.timer);
  const categoryNominees = getNomineesForCategory(categoryId);

  activeVoting = {
    categoryId,
    isOpen: categoryNominees.length > 0,
    openedAt: Date.now(),
    closesAt: Date.now() + VOTING_DURATION_SECONDS * 1000,
    timer: null,
  };

  if (categoryNominees.length > 0) {
    activeVoting.timer = setTimeout(() => {
      if (activeVoting.categoryId === categoryId && activeVoting.isOpen) {
        closeActiveVoting("timeout");
      }
    }, VOTING_DURATION_SECONDS * 1000);
    console.log(`[VOTING] Abierta categoría ${categoryId} por ${VOTING_DURATION_SECONDS} segundos`);
  } else {
    console.warn(`[VOTING] No se abrió categoría ${categoryId}: no tiene nominados.`);
  }

  publishAudienceStates(true);
  emitPresenterVoteSummary();
}

function makePresenterSnapshot(includeData = false) {
  const snapshot = {
    ...latestPresentation,
    hostConnected: Boolean(hostSocketId),
    voteSummary: getPresenterVoteSummary(),
  };
  if (includeData) Object.assign(snapshot, latestData, { audioConfig: loadAudioConfig(), ceremonySettings: loadCeremonySettings() });
  return snapshot;
}

function publishPresenterSnapshot(includeData = false) {
  io.to(PRESENTER_ROOM).emit("presenter:state", makePresenterSnapshot(includeData));
}

function makeAudienceSnapshot(socket, includeData = false) {
  const category = getCategoryById(latestPresentation.categoryId)
    || latestData.categories[latestPresentation.categoryIndex]
    || null;
  const categoryId = category?.id ?? null;
  const voterId = socket.data.voterId;
  const categoryVotes = categoryId == null
    ? null
    : votesByCategory.get(getVoteKey(categoryId, latestPresentation.ceremonyId));

  const snapshot = {
    ceremony: latestPresentation.ceremony,
    scene: latestPresentation.scene,
    categoryId,
    categoryName: category?.name || "",
    votingOpen: latestPresentation.scene === "voting" && isVotingOpen(),
    seconds: isVotingOpen() ? Math.max(0, Math.ceil((activeVoting.closesAt - Date.now()) / 1000)) : 0,
    hasVoted: Boolean(voterId && categoryVotes?.has(voterId)),
    ceremonySettings: loadCeremonySettings(),
  };

  // Solo se envían la fotografía y la lista de nominados de la categoría actual.
  // Nunca se envían conteos ni líderes a los teléfonos del público.
  if (includeData) {
    snapshot.nominees = categoryId == null ? [] : getNomineesForCategory(categoryId).map((nominee) => ({
      id: nominee.id,
      name: nominee.name,
      photo: nominee.photo || "",
    }));
  }

  return snapshot;
}

async function publishAudienceStates(includeData = false) {
  try {
    const audienceSockets = await io.in(AUDIENCE_ROOM).fetchSockets();
    for (const audienceSocket of audienceSockets) {
      audienceSocket.emit("audience:state", makeAudienceSnapshot(audienceSocket, includeData));
    }
  } catch (error) {
    console.error("No se pudo actualizar la pantalla del público:", error.message);
  }
}

io.on("connection", (socket) => {
  socket.emit("server:status", { hostConnected: Boolean(hostSocketId) });
  socket.data.failedPinAttempts = 0;
  socket.data.isPresenter = false;
  socket.data.presenterSessionToken = null;
  socket.data.isHost = false;
  socket.data.isAudience = false;

  socket.on("host:register", () => {
    hostSocketId = socket.id;
    socket.data.isHost = true;

    socket.emit("server:info", {
      presenterPin,
      localIp: getLocalIPv4(),
      frontendPort: FRONTEND_PORT,
      serverPort: PORT,
    });

    io.to(PRESENTER_ROOM).emit("host:status", { connected: true });
    socket.emit("host:voting-status", { open: isVotingOpen(), categoryId: activeVoting.categoryId });
    socket.emit("host:initial-data", { ...latestData, audioConfig: loadAudioConfig(), ceremonySettings: loadCeremonySettings() });
    publishPresenterSnapshot(true);
    publishAudienceStates(true);
    console.log(`[HOST] Computadora anfitriona conectada (${socket.id})`);
  });

  socket.on("host:data", (data = {}, callback) => {
    if (socket.id !== hostSocketId) {
      if (typeof callback === "function") callback({ success: false, message: "Este dispositivo no es la computadora anfitriona." });
      return;
    }

    try {
      latestData = savePersistentData(data);
      const result = {
        success: true,
        categoryCount: latestData.categories.length,
        nomineeCount: latestData.nominees.length,
        data: latestData,
      };
      if (typeof callback === "function") callback(result);
      socket.emit("host:data-saved", {
        success: true,
        categoryCount: result.categoryCount,
        nomineeCount: result.nomineeCount,
      });
      publishAudioConfig();
      publishPresenterSnapshot(true);
      publishAudienceStates(true);
      emitPresenterVoteSummary();
      console.log(`[DB] Datos guardados: ${result.categoryCount} categorías, ${result.nomineeCount} nominados.`);
    } catch (error) {
      console.error("[DB] Error al guardar categorías y nominados:", error);
      const result = { success: false, message: error.message || "No se pudieron guardar los datos." };
      if (typeof callback === "function") callback(result);
      socket.emit("host:data-error", result);
    }
  });

  socket.on("host:ceremony-settings", (payload = {}, callback) => {
    const respond = (result) => { if (typeof callback === "function") callback(result); };
    if (socket.id !== hostSocketId) {
      respond({ success: false, message: "Solo la computadora anfitriona puede cambiar la identidad de la ceremonia." });
      return;
    }

    try {
      const settings = saveCeremonySettings(payload);
      publishCeremonySettings();
      respond({ success: true, ceremonySettings: settings, message: "Identidad de la ceremonia guardada." });
    } catch (error) {
      console.error("[BRANDING] No se pudo guardar la identidad de la ceremonia:", error);
      respond({ success: false, message: error.message || "No se pudo guardar la identidad de la ceremonia." });
    }
  });

  socket.on("host:audio-upload", (payload = {}, callback) => {
    const respond = (result) => { if (typeof callback === "function") callback(result); };
    if (socket.id !== hostSocketId) {
      respond({ success: false, message: "Solo la computadora anfitriona puede administrar el audio." });
      return;
    }

    try {
      const assetDetails = getAudioAssetKeyDetails(payload.key);
      if (!assetDetails) throw new Error("El tipo de audio seleccionado no es válido.");

      const mimeType = String(payload.mimeType || "").toLowerCase();
      const extensionByMime = {
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
        "audio/wave": "wav",
        "audio/ogg": "ogg",
        "audio/mp4": "m4a",
        "audio/x-m4a": "m4a",
        "audio/aac": "aac",
        "audio/webm": "webm",
      };
      if (!extensionByMime[mimeType]) throw new Error("Formato no compatible. Utiliza MP3, WAV, OGG, M4A, AAC o WebM.");

      const dataUrl = String(payload.dataUrl || "");
      const prefix = `data:${mimeType};base64,`;
      if (!dataUrl.startsWith(prefix)) throw new Error("No se pudo leer el archivo de audio.");
      const buffer = Buffer.from(dataUrl.slice(prefix.length).replace(/\s/g, ""), "base64");
      const maxBytes = 18 * 1024 * 1024;
      if (!buffer.length) throw new Error("El archivo de audio está vacío.");
      if (buffer.length > maxBytes) throw new Error("El audio supera el límite de 18 MB.");

      const old = db.prepare("SELECT file_name FROM audio_assets WHERE asset_key = ?").get(assetDetails.key);
      const victoryCount = db.prepare("SELECT COUNT(*) AS total FROM audio_assets WHERE asset_key = 'victory' OR asset_key GLOB 'victory_[2-5]'").get().total;
      const isVictoryTrack = assetDetails.key === "victory" || /^victory_[2-5]$/.test(assetDetails.key);
      if (isVictoryTrack && !old && victoryCount >= 5) {
        throw new Error("Ya tienes cinco canciones de victoria. Elimina una antes de agregar otra.");
      }

      const safeKey = assetDetails.key.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 70);
      const fileName = `audio-${safeKey}-${crypto.randomUUID()}.${extensionByMime[mimeType]}`;
      fs.writeFileSync(path.join(AUDIO_DIR, fileName), buffer, { flag: "wx" });

      db.prepare(`
        INSERT INTO audio_assets (asset_key, category_id, file_name, original_name, mime_type, updated_at)
        VALUES (@asset_key, @category_id, @file_name, @original_name, @mime_type, CURRENT_TIMESTAMP)
        ON CONFLICT(asset_key) DO UPDATE SET
          category_id = excluded.category_id,
          file_name = excluded.file_name,
          original_name = excluded.original_name,
          mime_type = excluded.mime_type,
          updated_at = CURRENT_TIMESTAMP
      `).run({
        asset_key: assetDetails.key,
        category_id: assetDetails.categoryId == null ? null : String(assetDetails.categoryId),
        file_name: fileName,
        original_name: String(payload.originalName || fileName).slice(0, 180),
        mime_type: mimeType,
      });

      if (old?.file_name && old.file_name !== fileName) {
        try { fs.unlinkSync(path.join(AUDIO_DIR, old.file_name)); } catch {}
      }

      const config = publishAudioConfig();
      respond({ success: true, message: "Audio guardado correctamente.", audioConfig: config });
      console.log(`[AUDIO] Archivo guardado: ${assetDetails.key} (${buffer.length} bytes)`);
    } catch (error) {
      console.error("[AUDIO] Error al guardar archivo:", error.message);
      respond({ success: false, message: error.message || "No se pudo guardar el audio." });
    }
  });

  socket.on("host:audio-delete", (payload = {}, callback) => {
    const respond = (result) => { if (typeof callback === "function") callback(result); };
    if (socket.id !== hostSocketId) {
      respond({ success: false, message: "Solo la computadora anfitriona puede administrar el audio." });
      return;
    }

    const assetDetails = getAudioAssetKeyDetails(payload.key);
    if (!assetDetails) {
      respond({ success: false, message: "El tipo de audio seleccionado no es válido." });
      return;
    }

    const old = db.prepare("SELECT file_name FROM audio_assets WHERE asset_key = ?").get(assetDetails.key);
    db.prepare("DELETE FROM audio_assets WHERE asset_key = ?").run(assetDetails.key);
    if (old?.file_name) {
      try { fs.unlinkSync(path.join(AUDIO_DIR, old.file_name)); } catch {}
    }
    const config = publishAudioConfig();
    respond({ success: true, message: "Audio eliminado.", audioConfig: config });
  });

  socket.on("host:audio-settings", (payload = {}, callback) => {
    const respond = (result) => { if (typeof callback === "function") callback(result); };
    if (socket.id !== hostSocketId) {
      respond({ success: false, message: "Solo la computadora anfitriona puede cambiar el audio." });
      return;
    }
    const current = loadAudioConfig().settings;
    const musicVolume = Number.isFinite(Number(payload.musicVolume))
      ? Math.max(0, Math.min(1, Number(payload.musicVolume))) : current.musicVolume;
    const effectsVolume = Number.isFinite(Number(payload.effectsVolume))
      ? Math.max(0, Math.min(1, Number(payload.effectsVolume))) : current.effectsVolume;
    const muted = typeof payload.muted === "boolean" ? payload.muted : current.muted;
    db.prepare("UPDATE audio_settings SET music_volume = ?, effects_volume = ?, muted = ? WHERE id = 1")
      .run(musicVolume, effectsVolume, muted ? 1 : 0);
    const config = publishAudioConfig();
    respond({ success: true, audioConfig: config });
  });

  socket.on("host:state", (state = {}) => {
    if (socket.id !== hostSocketId) return;
    const previousScene = latestPresentation.scene;
    const previousCategoryId = latestPresentation.categoryId;
    const previousCeremonyId = latestPresentation.ceremonyId;
    const nextCeremonyId = state.ceremonyId == null ? "" : String(state.ceremonyId);
    const newCeremonySession = Boolean(state.ceremony) && nextCeremonyId !== previousCeremonyId;

    if (newCeremonySession) {
      if (activeVoting.isOpen) closeActiveVoting("new-ceremony");
      votesByCategory.clear();
    }

    latestPresentation = {
      ceremony: Boolean(state.ceremony),
      ceremonyId: nextCeremonyId,
      scene: typeof state.scene === "string" ? state.scene : "welcome",
      categoryIndex: Number.isInteger(state.categoryIndex) ? state.categoryIndex : 0,
      categoryId: state.categoryId ?? null,
      visibleNomineeCount: Number.isInteger(state.visibleNomineeCount) ? state.visibleNomineeCount : 0,
      seconds: Number.isInteger(state.seconds) ? state.seconds : 0,
      previewWinnerId: state.previewWinnerId == null ? "" : String(state.previewWinnerId),
      confirmedWinnerId: state.confirmedWinnerId == null ? "" : String(state.confirmedWinnerId),
    };

    const categoryChanged = String(previousCategoryId) !== String(latestPresentation.categoryId);
    const sceneChanged = previousScene !== latestPresentation.scene;

    if (latestPresentation.scene === "voting") {
      if (sceneChanged || categoryChanged) openVoting(latestPresentation.categoryId);
      else if (!isVotingOpen()) {
        // Si el temporizador del servidor ya cerró, no reabrimos esta categoría.
        socket.emit("host:voting-expired", { categoryId: latestPresentation.categoryId });
      }
    } else if (activeVoting.isOpen) {
      closeActiveVoting("scene-change");
    }

    publishPresenterSnapshot();
    if (sceneChanged || categoryChanged) publishAudienceStates(true);
    else publishAudienceStates(false);
    emitPresenterVoteSummary();
  });

  socket.on("host:voting-expired-ack", () => {
    if (socket.id !== hostSocketId) return;
    publishPresenterSnapshot();
    publishAudienceStates(false);
  });

  function grantPresenterAccess(sessionSocket, sessionToken = "", callback) {
    sessionSocket.data.isPresenter = true;
    sessionSocket.join(PRESENTER_ROOM);
    if (sessionToken) sessionSocket.data.presenterSessionToken = sessionToken;

    const response = { success: true, ...(sessionToken ? { sessionToken } : {}) };
    if (typeof callback === "function") callback(response);
    sessionSocket.emit("presenter:auth-result", response);
    sessionSocket.emit("presenter:state", makePresenterSnapshot(true));
    sessionSocket.emit("presenter:votes", getPresenterVoteSummary());
    sessionSocket.emit("presenter:audio-config", loadAudioConfig());
    sessionSocket.emit("host:status", { connected: Boolean(hostSocketId) });
    console.log(`[PRESENTER] Control remoto autorizado (${sessionSocket.id})`);
  }

  socket.on("presenter:authenticate", (payload = {}, callback) => {
    const suppliedPin = String(payload.pin || "").trim();

    if (suppliedPin !== presenterPin) {
      socket.data.failedPinAttempts += 1;
      const response = {
        success: false,
        message: "La clave no coincide. Revisa el código privado en la computadora.",
      };
      if (typeof callback === "function") callback(response);
      socket.emit("presenter:auth-result", response);
      if (socket.data.failedPinAttempts >= 8) socket.disconnect(true);
      return;
    }

    const sessionToken = crypto.randomBytes(32).toString("hex");
    presenterSessionTokens.add(sessionToken);
    grantPresenterAccess(socket, sessionToken, callback);
  });

  socket.on("presenter:resume", (payload = {}, callback) => {
    const sessionToken = String(payload.sessionToken || "").trim();
    if (!sessionToken || !presenterSessionTokens.has(sessionToken)) {
      const response = {
        success: false,
        message: "La sesión anterior ya no está disponible. Introduce la nueva clave del presentador.",
      };
      if (typeof callback === "function") callback(response);
      socket.emit("presenter:auth-result", response);
      return;
    }

    grantPresenterAccess(socket, sessionToken, callback);
    console.log(`[PRESENTER] Sesión restaurada (${socket.id})`);
  });

  socket.on("presenter:logout", (payload = {}, callback) => {
    const sessionToken = socket.data.presenterSessionToken;
    if (sessionToken) presenterSessionTokens.delete(sessionToken);
    socket.data.presenterSessionToken = null;
    socket.data.isPresenter = false;
    socket.leave(PRESENTER_ROOM);
    if (typeof callback === "function") callback({ success: true });
    console.log(`[PRESENTER] Sesión cerrada (${socket.id})`);
  });

  socket.on("presenter:command", (command = {}, callback) => {
    if (!socket.data.isPresenter || !socket.data.presenterSessionToken || !presenterSessionTokens.has(socket.data.presenterSessionToken)) {
      if (typeof callback === "function") callback({ success: false, message: "Acceso no autorizado. Vuelve a iniciar sesión." });
      return;
    }

    const allowedActions = new Set(["next", "previous", "selectWinner", "confirmWinner", "reveal", "audioSettings", "audioTest", "masterVolume"]);
    if (!allowedActions.has(command.action)) {
      if (typeof callback === "function") callback({ success: false, message: "Comando no válido." });
      return;
    }

    if (!hostSocketId) {
      if (typeof callback === "function") callback({ success: false, message: "La computadora no está conectada." });
      return;
    }

    if (command.action === "masterVolume") {
      const rawVolume = Number(command.payload?.masterVolume);
      if (!Number.isFinite(rawVolume)) {
        if (typeof callback === "function") callback({ success: false, message: "El volumen recibido no es válido." });
        return;
      }
      const masterVolume = Math.max(0, Math.min(1, rawVolume));
      db.prepare("UPDATE audio_settings SET master_volume = ? WHERE id = 1").run(masterVolume);
      const audioConfig = publishAudioConfig(false);
      if (typeof callback === "function") callback({ success: true, audioConfig });
      return;
    }

    io.to(hostSocketId).emit("host:command", {
      action: command.action,
      payload: command.payload || {},
    });
    if (typeof callback === "function") callback({ success: true });
  });

  socket.on("audience:join", (payload = {}, callback) => {
    const voterId = String(payload.voterId || "").trim();
    if (voterId.length < 12 || voterId.length > 100) {
      const result = { success: false, message: "No se pudo identificar este dispositivo. Recarga la página." };
      if (typeof callback === "function") callback(result);
      socket.emit("audience:join-result", result);
      return;
    }

    socket.data.isAudience = true;
    socket.data.voterId = voterId;
    socket.join(AUDIENCE_ROOM);
    const result = { success: true };
    if (typeof callback === "function") callback(result);
    socket.emit("audience:join-result", result);
    socket.emit("audience:state", makeAudienceSnapshot(socket, true));
    console.log(`[AUDIENCE] Dispositivo conectado (${socket.id})`);
  });

  socket.on("audience:vote", (payload = {}, callback) => {
    const respond = (result) => {
      if (typeof callback === "function") callback(result);
      socket.emit("audience:vote-result", result);
    };

    if (!socket.data.isAudience || !socket.data.voterId) {
      respond({ success: false, code: "NOT_JOINED", message: "Conecta este teléfono antes de votar." });
      return;
    }

    const categoryId = latestPresentation.categoryId;
    if (latestPresentation.scene !== "voting" || !isVotingOpen()) {
      respond({ success: false, code: "CLOSED", message: "La votación de esta categoría no está abierta." });
      socket.emit("audience:state", makeAudienceSnapshot(socket, true));
      return;
    }

    const nominee = latestData.nominees.find((item) => String(item.id) === String(payload.nomineeId)
      && nomineeBelongsToCategory(item, categoryId));
    if (!nominee) {
      respond({ success: false, code: "INVALID_NOMINEE", message: "Selecciona un nominado de la categoría actual." });
      return;
    }

    const votes = getVotesForCategory(categoryId, latestPresentation.ceremonyId);
    if (votes.has(socket.data.voterId)) {
      respond({ success: false, code: "ALREADY_VOTED", message: "Este teléfono ya registró su voto en esta categoría." });
      socket.emit("audience:state", makeAudienceSnapshot(socket, true));
      return;
    }

    votes.set(socket.data.voterId, {
      nomineeId: String(nominee.id),
      createdAt: Date.now(),
    });

    respond({ success: true, message: "Tu voto fue registrado correctamente." });
    socket.emit("audience:state", makeAudienceSnapshot(socket, true));
    publishPresenterSnapshot();
    emitPresenterVoteSummary();
    console.log(`[VOTE] Categoría ${categoryId}: voto recibido para nominado ${nominee.id} (total ${votes.size})`);
  });

  socket.on("disconnect", () => {
    if (socket.id === hostSocketId) {
      hostSocketId = null;
      io.to(PRESENTER_ROOM).emit("host:status", { connected: false });
      publishPresenterSnapshot();
      console.log("[HOST] Computadora anfitriona desconectada");
    }
  });
});

httpServer.listen(PORT, "0.0.0.0", () => {
  const localIp = getLocalIPv4();
  console.log("\n============================================");
  console.log("       AWARD SIMULATOR · SERVIDOR LOCAL");
  console.log("============================================");
  console.log(`Servidor:       http://localhost:${PORT}`);
  console.log(`Estado:         http://localhost:${PORT}/health`);
  console.log(`Red local:      ${localIp ? `http://${localIp}:${FRONTEND_PORT}` : "No se detectó una IP Wi-Fi"}`);
  console.log(`Clave privada:  ${presenterPin}`);
  console.log("Mantén esta terminal abierta durante la ceremonia.\n");
});

httpServer.on("error", (error) => {
  console.error("No se pudo iniciar el servidor local:", error.message);

  if (error.code === "EADDRINUSE") {
    console.error(`El puerto ${PORT} ya está en uso. Cierra otro servidor o cambia PORT en server.cjs.`);
  }

  // En modo normal cerramos SQLite y finalizamos Node.
  // En modo escritorio, Electron se encargará del cierre.
  if (!IS_DESKTOP) {
    try {
      db.close();
    } catch {}

    process.exit(1);
  }
});

let isShuttingDown = false;

function shutdown(signal, onClosed) {
  if (isShuttingDown) return;

  isShuttingDown = true;

  console.log(`\n[SERVER] Cerrando con ${signal}; guardando cambios SQLite...`);

  if (activeVoting.timer) {
    clearTimeout(activeVoting.timer);
  }

  let finished = false;

  const forceExitTimer = setTimeout(() => {
    const error = new Error("El servidor tardó demasiado en cerrarse.");

    if (!IS_DESKTOP) {
      process.exit(1);
    }

    finish(error);
  }, 5000);

  forceExitTimer.unref();

  function finish(serverError) {
    if (finished) return;

    finished = true;
    clearTimeout(forceExitTimer);

    let shutdownError = serverError || null;

    try {
      if (db.open) {
        db.pragma("wal_checkpoint(TRUNCATE)");
        db.close();
        console.log("[DB] Base de datos cerrada correctamente.");
      }
    } catch (error) {
      console.error("[DB] Error al cerrar SQLite:", error.message);
      shutdownError = shutdownError || error;
    }

    if (typeof onClosed === "function") {
      onClosed(shutdownError);
    }

    // En modo normal, Node termina por sí mismo.
    // En escritorio, Electron decide cuándo terminar.
    if (!IS_DESKTOP) {
      process.exit(shutdownError ? 1 : 0);
    }
  }

  if (httpServer.listening) {
    httpServer.close((error) => {
      finish(error);
    });
  } else {
    finish();
  }
}

process.on("SIGINT", () => shutdown("Ctrl+C"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// Permitimos que Electron controle el servidor.
module.exports = {
  httpServer,
  shutdown,
};