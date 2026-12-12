"use strict";const e=require("electron");e.contextBridge.exposeInMainWorld("ipcRenderer",{invoke(r,...n){return e.ipcRenderer.invoke(r,...n)}});
