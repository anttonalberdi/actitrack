import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 980,
    minHeight: 700,
    backgroundColor: "#0b0b0b",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

ipcMain.handle("save-csv", async (_event, { content, defaultPath }) => {
  if (typeof content !== "string") {
    throw new Error("Invalid CSV content.");
  }
  const targetWindow =
    mainWindow ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const fallbackPath = path.join(app.getPath("desktop"), defaultPath || "actitrack.csv");
  const { canceled, filePath } = await dialog.showSaveDialog(targetWindow, {
    title: "Save analysis CSV",
    defaultPath: fallbackPath,
    filters: [{ name: "CSV", extensions: ["csv"] }]
  });
  if (canceled || !filePath) {
    return { canceled: true };
  }
  await writeFile(filePath, content, "utf8");
  return { canceled: false, filePath };
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    const isAllowed =
      url.startsWith("file://") ||
      (devServerUrl && url.startsWith(devServerUrl));
    if (!isAllowed) {
      event.preventDefault();
      dialog.showMessageBox({
        type: "warning",
        message: "Navigation blocked",
        detail: "External navigation is disabled in this prototype."
      });
    }
  });
});
