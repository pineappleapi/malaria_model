import regularUrl from '@fontsource/poppins/files/poppins-latin-400-normal.woff2?url'
import semiboldUrl from '@fontsource/poppins/files/poppins-latin-600-normal.woff2?url'

const svgNS = 'http://www.w3.org/2000/svg'

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

let embeddedFonts: Promise<string> | undefined
function svgFonts() {
  embeddedFonts ??= Promise.all([[400, regularUrl], [600, semiboldUrl]].map(async ([weight, url]) => {
    const response = await fetch(String(url))
    if (!response.ok) throw new Error('Could not load the figure font.')
    return `@font-face{font-family:Poppins;font-weight:${weight};src:url(${await readDataUrl(await response.blob())}) format('woff2')}`
  })).then(rules => rules.join('\n')).catch(error => {
    embeddedFonts = undefined
    throw error
  })
  return embeddedFonts
}

function save(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 30_000)
}

// Insert a standard, uncompressed UTF-8 iTXt chunk immediately before IEND.
export async function saveFigurePng(blob: Blob, name: string, metadata: object) {
  const original = new Uint8Array(await blob.arrayBuffer())
  const bytes = new TextEncoder().encode('Simulation\0\0\0\0\0' + JSON.stringify(metadata))
  const chunk = new Uint8Array(bytes.length + 12)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, bytes.length)
  chunk.set([105, 84, 88, 116], 4)
  chunk.set(bytes, 8)
  let crc = -1
  for (const value of chunk.subarray(4, -4)) {
    crc ^= value
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  view.setUint32(chunk.length - 4, (crc ^ -1) >>> 0)
  save(new Blob([original.slice(0, -12), chunk, original.slice(-12)], { type: 'image/png' }), name + '.png')
}

export interface FigureExportOptions {
  name: string
  format: 'svg' | 'png'
  metadata: object
}

/** Export a standalone styled SVG, or rasterize that figure at two pixels per unit. */
export async function downloadFigure(svg: SVGSVGElement, options: FigureExportOptions) {
  const graphic = svg.cloneNode(true) as SVGSVGElement
  const width = graphic.viewBox.baseVal.width || parseFloat(graphic.getAttribute('width') || '') || svg.clientWidth
  const height = graphic.viewBox.baseVal.height || parseFloat(graphic.getAttribute('height') || '') || svg.clientHeight
  if (!(width > 0 && height > 0)) throw new Error('The figure needs a positive width and height.')
  graphic.setAttribute('width', String(width))
  graphic.setAttribute('height', String(height))
  graphic.setAttribute('font-family', 'Poppins, sans-serif')
  const style = document.createElementNS(svgNS, 'style')
  style.textContent = await svgFonts()
  const metadata = document.createElementNS(svgNS, 'metadata')
  metadata.textContent = JSON.stringify(options.metadata)
  graphic.prepend(metadata, style)
  const blob = new Blob([new XMLSerializer().serializeToString(graphic)], { type: 'image/svg+xml;charset=utf-8' })
  if (options.format === 'svg') {
    save(blob, options.name + '.svg')
    return
  }
  const source = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * 2)
    canvas.height = Math.round(height * 2)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The browser could not create the image.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(new Error('The browser could not save the image.')), 'image/png'))
    await saveFigurePng(png, options.name, options.metadata)
  } finally {
    URL.revokeObjectURL(source)
  }
}
