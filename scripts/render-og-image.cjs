// Renders scripts/og-image.html to public/chromatic-preview.png (the link-preview card).
// Run: npx electron scripts/render-og-image.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const WIDTH = 1200
const HEIGHT = 630

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: WIDTH, height: HEIGHT, useContentSize: true, show: false })
  await win.loadFile(path.join(__dirname, 'og-image.html'))
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
  const image = (await win.webContents.capturePage()).resize({ width: WIDTH, height: HEIGHT, quality: 'best' })
  fs.writeFileSync(path.join(__dirname, '../public/chromatic-preview.png'), image.toPNG())
  app.quit()
})
