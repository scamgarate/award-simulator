const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { databasePath, nomineePhotoDir, audioDir, brandingDir, backupDir } = require("./storage.cjs");

function timestampForFolder() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

async function createBackup() {
  if (!fs.existsSync(databasePath)) {
    throw new Error("Todavía no existe una base de datos. Inicia el servidor y guarda al menos una categoría.");
  }

  const destination = path.join(backupDir, `respaldo-${timestampForFolder()}`);
  const destinationPhotos = path.join(destination, "uploads", "nominees");
  const destinationAudio = path.join(destination, "uploads", "audio");
  const destinationBranding = path.join(destination, "uploads", "branding");
  fs.mkdirSync(destinationPhotos, { recursive: true });
  fs.mkdirSync(destinationAudio, { recursive: true });
  fs.mkdirSync(destinationBranding, { recursive: true });

  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    await db.backup(path.join(destination, "bienestar-awards.sqlite"));
  } finally {
    db.close();
  }

  if (fs.existsSync(nomineePhotoDir)) {
    fs.cpSync(nomineePhotoDir, destinationPhotos, { recursive: true });
  }
  if (fs.existsSync(audioDir)) {
    fs.cpSync(audioDir, destinationAudio, { recursive: true });
  }
  if (fs.existsSync(brandingDir)) {
    fs.cpSync(brandingDir, destinationBranding, { recursive: true });
  }

  console.log("\n[BACKUP] Respaldo creado correctamente:");
  console.log(destination);
  console.log("Conserva juntos el archivo SQLite y las carpetas uploads (fotografías, audio y logotipo de la ceremonia).\n");
}

createBackup().catch((error) => {
  console.error("[BACKUP] No se pudo crear el respaldo:", error.message);
  process.exitCode = 1;
});
