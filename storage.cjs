const fs = require("fs");
const os = require("os");
const path = require("path");

// En Windows usamos AppData Local para que SQLite y los archivos multimedia
// no trabajen directamente dentro de carpetas sincronizadas como OneDrive.
const storageRoot = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, "MizukiSoftware", "BienestarAwards")
  : path.join(os.homedir(), ".local", "share", "MizukiSoftware", "BienestarAwards");

const databasePath = path.join(storageRoot, "bienestar-awards.sqlite");
const nomineePhotoDir = path.join(storageRoot, "uploads", "nominees");
const audioDir = path.join(storageRoot, "uploads", "audio");
const brandingDir = path.join(storageRoot, "uploads", "branding");
const backupDir = path.join(storageRoot, "backups");

fs.mkdirSync(nomineePhotoDir, { recursive: true });
fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(brandingDir, { recursive: true });
fs.mkdirSync(backupDir, { recursive: true });

module.exports = {
  storageRoot,
  databasePath,
  nomineePhotoDir,
  audioDir,
  brandingDir,
  backupDir,
};
