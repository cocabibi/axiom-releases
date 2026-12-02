"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("axiomDesktop", {
  version: ipcRenderer.sendSync("axiom:version"),
  platform: process.platform,
  openPath: (p) => ipcRenderer.invoke("axiom:openPath", p),
  openExternal: (url) => ipcRenderer.invoke("axiom:openExternal", url),
  dataDir: () => ipcRenderer.invoke("axiom:dataDir"),
  checkUpdates: () => ipcRenderer.invoke("axiom:checkUpdates"),
  installUpdate: () => ipcRenderer.send("axiom:installUpdate"),
  onUpdate: (cb) => {
    const fn = (_e, info) => cb(info);
    ipcRenderer.on("axiom:update", fn);
    return () => ipcRenderer.removeListener("axiom:update", fn);
  },
});
