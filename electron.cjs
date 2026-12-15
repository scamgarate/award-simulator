
const { app, BrowserWindow, dialog } = require("electron");

// Activamos el modo de escritorio antes de cargar el servidor.
process.env.AWARD_SIMULATOR_DESKTOP = "1";

let mainWindow = null;
let serverController = null;
let isShuttingDown = false;
let serverStopped = false;

// Esperar hasta que el servidor esté disponible.
function waitForServer(httpServer) {
  return new Promise((resolve, reject) => {
    if (httpServer.listening) {
      resolve();
      return;
    }

    const onListening = () => {
      cleanup();
      resolve();
    };

    const onError = (error) => {
      cleanup();
      reject(error);
    };

    function cleanup() {
      httpServer.removeListener("listening", onListening);
      httpServer.removeListener("error", onError);
    }

    httpServer.once("listening", onListening);
    httpServer.once("error", onError);
  });
}

// Crear la ventana principal.
function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: "Award Simulator",
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#11100D",
    autoHideMenuBar: true,
    show: false,

    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.loadURL("http://127.0.0.1:3001").catch((error) => {
    dialog.showErrorBox(
      "Error al abrir Award Simulator",
      error.message
    );

    app.quit();
  });
}

// Iniciar el servidor y después abrir la ventana.
async function startApplication() {
  try {
    console.log("[ELECTRON] Iniciando Award Simulator...");

    serverController = require("./server.cjs");

    await waitForServer(serverController.httpServer);

    console.log("[ELECTRON] Servidor iniciado correctamente.");

    createMainWindow();

  } catch (error) {
    console.error("[ELECTRON] Error de inicio:", error);

    dialog.showErrorBox(
      "No se pudo iniciar Award Simulator",
      `${error.message}\n\nComprueba que el puerto 3001 esté disponible.`
    );

    app.quit();
  }
}

// Cuando Electron esté listo, iniciamos todo.
app.whenReady().then(startApplication);

// En macOS se puede volver a abrir la ventana.
app.on("activate", () => {
  if (
    BrowserWindow.getAllWindows().length === 0 &&
    serverController?.httpServer.listening
  ) {
    createMainWindow();
  }
});

// Comportamiento al cerrar las ventanas.
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// Cerrar SQLite ordenadamente antes de terminar Electron.
app.on("before-quit", (event) => {
  if (!serverController || serverStopped) {
    return;
  }

  event.preventDefault();

  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  console.log("[ELECTRON] Cerrando servidor y base de datos...");

  serverController.shutdown(
    "Cierre de Award Simulator",
    (error) => {
      serverStopped = true;

      if (error) {
        console.error("[ELECTRON] Error durante el cierre:", error);
      }

      app.quit();
    }
  );
});
