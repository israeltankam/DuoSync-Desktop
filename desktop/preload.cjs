const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('duoLocal',{config:()=>ipcRenderer.invoke('get-config'),action:data=>ipcRenderer.invoke('action',data),status:fn=>ipcRenderer.on('status',(_e,message)=>fn(message)),viewState:fn=>ipcRenderer.on('view-state',(_e,s)=>fn(s)),focusAddress:fn=>ipcRenderer.on('focus-address',()=>fn())});
