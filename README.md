# mdDisplay

Editor de markdown minimalista para Windows: editor a la izquierda, vista previa a la derecha.

Stack: Tauri 2 (Rust) · CodeMirror 6 · markdown-it · highlight.js · TypeScript + Vite.

## Desarrollo

```sh
npm install
npm run tauri dev      # app en modo desarrollo con recarga en caliente
npm run tauri build    # instalador en src-tauri/target/release/bundle/
```

Requisitos: Node, Rust (rustup) y Visual Studio Build Tools (C++). WebView2 viene con Windows 11.

## Atajos

| Atajo | Acción |
|---|---|
| Ctrl+N (o Ctrl+T) | Nueva pestaña vacía |
| Ctrl+O | Abrir (admite varios archivos) |
| Ctrl+S / Ctrl+Shift+S | Guardar / guardar como |
| Ctrl+W | Cerrar pestaña (también clic central) |
| Ctrl+Tab / Ctrl+Shift+Tab | Pestaña siguiente / anterior |
| Ctrl+1 / 2 / 3 | Solo editor / dividido / solo vista previa |
| Ctrl+Shift+L | Tema claro / oscuro |
| Ctrl+F | Buscar en el editor |

Todo se abre como pestañas en una única ventana: arrastrar archivos, hacer doble clic en un `.md`
(el instalador asocia la extensión) o volver a abrir la app (crea una pestaña vacía).
Al guardar un documento nuevo, se propone como nombre su primer título.
