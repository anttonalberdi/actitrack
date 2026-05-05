const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("actitrack", {
  platform: process.platform,
  saveCsv: ({ content, defaultPath }) =>
    ipcRenderer.invoke("save-csv", { content, defaultPath })
});
