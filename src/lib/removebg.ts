import axios from 'axios'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import * as ort from 'onnxruntime-node'
import sharp from 'sharp'

const MODEL_INPUT_SIZE = 1024
const DEFAULT_MODEL_URL =
    process.env.REMOVEBG_MODEL_URL ||
    'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx'
const DEFAULT_MODEL_PATH =
    process.env.REMOVEBG_MODEL_PATH ||
    path.resolve(process.cwd(), 'data/models/rmbg-1.4-quantized.onnx')
const DEFAULT_IDLE_TIMEOUT_MS = Number(
    process.env.REMOVEBG_IDLE_TIMEOUT_MS ?? 5 * 60 * 1000
)

export type RemoveBgSize =
    | 'auto'
    | 'preview'
    | 'regular'
    | 'medium'
    | 'hd'
    | 'full'
    | '4k'

export type RemoveBgFormat = 'auto' | 'png' | 'jpg' | 'webp'

export type RemoveBgMode = 'auto' | 'ai' | 'flood'

export type RemoveBgFillHoles = 'auto' | boolean

export interface RemoveBgOptions {
    /** Accepted for drop-in compatibility with remove.bg; not required locally. */
    apiKey?: string
    /**
     * Removal mode:
     * - 'auto' (default): ONNX RMBG-1.4 with automatic hole-filling and solid-background flood-fill fallback if the AI mask is noisy.
     * - 'ai': always use ONNX RMBG-1.4.
     * - 'flood': outer solid color flood-fill only.
     */
    mode?: RemoveBgMode
    /**
     * Fill enclosed transparent holes inside closed foreground outlines (e.g. white cartoon characters).
     * - 'auto' (default): automatically fills when AI hollowed out an outlined illustration.
     * - true: always keep enclosed interiors opaque, removing only outer background.
     * - false: keep raw AI alpha mask as-is.
     */
    fillHoles?: RemoveBgFillHoles
    /** Color distance tolerance (0-255) for 'flood' mode. Defaults to 32. */
    tolerance?: number
    /** Output size cap similar to remove.bg API. Defaults to 'auto' (original size). */
    size?: RemoveBgSize
    /** Output image format. Defaults to 'auto' ('png'). */
    format?: RemoveBgFormat
    /** Solid background color (hex or CSS color) to flatten transparent areas onto. */
    bg_color?: string
    /** Trim empty transparent borders around the foreground subject. */
    crop?: boolean
    /** Padding in pixels added around the cropped subject when crop is true. */
    crop_margin?: number
    /** Optional file path to save the resulting image to. */
    outputFile?: string
    /** Custom local path for the ONNX model file. */
    modelPath?: string
    /** Custom URL to download the ONNX model from if not cached locally. */
    modelUrl?: string
}

export interface RemoveBgBase64Options extends RemoveBgOptions {
    base64img: string
}

export interface RemoveBgBufferOptions extends RemoveBgOptions {
    buffer: Buffer
}

export interface RemoveBgFileOptions extends RemoveBgOptions {
    path: string
}

export interface RemoveBgUrlOptions extends RemoveBgOptions {
    url: string
}

export interface RemoveBgResult {
    base64img: string
    buffer: Buffer
    width: number
    height: number
}

const SIZE_MAX_DIMENSION: Partial<Record<RemoveBgSize, number>> = {
    preview: 625,
    medium: 1500,
    hd: 2500,
}

let cachedSession: ort.InferenceSession | null = null
let cachedSessionModelPath: string | null = null
let sessionLoadPromise: Promise<ort.InferenceSession> | null = null
let idleTimer: NodeJS.Timeout | null = null
const activeDownloads = new Map<string, Promise<string>>()

function resetIdleTimer(): void {
    if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = null
    }
    if (DEFAULT_IDLE_TIMEOUT_MS > 0) {
        idleTimer = setTimeout(() => {
            void disposeRemoveBgSession()
        }, DEFAULT_IDLE_TIMEOUT_MS)
        idleTimer.unref()
    }
}

export async function disposeRemoveBgSession(): Promise<void> {
    if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = null
    }
    const session = cachedSession
    cachedSession = null
    cachedSessionModelPath = null
    if (session) {
        await session.release()
    }
}

async function fileExistsAndNonEmpty(filePath: string): Promise<boolean> {
    try {
        const stat = await fsp.stat(filePath)
        return stat.isFile() && stat.size > 0
    } catch {
        return false
    }
}

export async function ensureRemoveBgModel(
    modelPath: string = DEFAULT_MODEL_PATH,
    modelUrl: string = DEFAULT_MODEL_URL
): Promise<string> {
    if (await fileExistsAndNonEmpty(modelPath)) {
        return modelPath
    }

    const existingDownload = activeDownloads.get(modelPath)
    if (existingDownload) {
        return existingDownload
    }

    const downloadPromise = (async () => {
        await fsp.mkdir(path.dirname(modelPath), { recursive: true })
        const tempPath = `${modelPath}.download-${process.pid}-${Date.now()}`

        try {
            const response = await axios.get(modelUrl, {
                responseType: 'stream',
                maxRedirects: 5,
                timeout: 120_000,
            })

            const expectedLength = Number(
                response.headers['content-length'] || 0
            )
            await pipeline(response.data, fs.createWriteStream(tempPath))

            const stat = await fsp.stat(tempPath)
            if (
                stat.size === 0 ||
                (expectedLength > 0 && stat.size < expectedLength)
            ) {
                throw new Error(
                    `Incomplete model download (${stat.size}/${expectedLength} bytes)`
                )
            }

            await fsp.rename(tempPath, modelPath)
            return modelPath
        } catch (error) {
            await fsp.rm(tempPath, { force: true }).catch(() => undefined)
            throw new Error(
                `Failed to download RMBG-1.4 ONNX model from ${modelUrl}: ${
                    error instanceof Error ? error.message : String(error)
                }`
            )
        } finally {
            activeDownloads.delete(modelPath)
        }
    })()

    activeDownloads.set(modelPath, downloadPromise)
    return downloadPromise
}

async function getSession(
    modelPath: string = DEFAULT_MODEL_PATH,
    modelUrl: string = DEFAULT_MODEL_URL
): Promise<ort.InferenceSession> {
    if (cachedSession && cachedSessionModelPath === modelPath) {
        resetIdleTimer()
        return cachedSession
    }

    if (sessionLoadPromise && cachedSessionModelPath === modelPath) {
        return sessionLoadPromise
    }

    if (cachedSession && cachedSessionModelPath !== modelPath) {
        await disposeRemoveBgSession()
    }

    cachedSessionModelPath = modelPath
    sessionLoadPromise = (async () => {
        const resolvedModelPath = await ensureRemoveBgModel(modelPath, modelUrl)
        const session = await ort.InferenceSession.create(resolvedModelPath, {
            executionProviders: ['cpu'],
            graphOptimizationLevel: 'all',
        })
        cachedSession = session
        resetIdleTimer()
        return session
    })()

    try {
        return await sessionLoadPromise
    } catch (error) {
        cachedSessionModelPath = null
        throw error
    } finally {
        sessionLoadPromise = null
    }
}

function buildInputTensor(rgbPixels: Buffer, size: number): ort.Tensor {
    const planeSize = size * size
    const floatData = new Float32Array(3 * planeSize)

    for (let i = 0; i < planeSize; i++) {
        const offset = i * 3
        floatData[i] = rgbPixels[offset] / 255.0 - 0.5
        floatData[i + planeSize] = rgbPixels[offset + 1] / 255.0 - 0.5
        floatData[i + 2 * planeSize] = rgbPixels[offset + 2] / 255.0 - 0.5
    }

    return new ort.Tensor('float32', floatData, [1, 3, size, size])
}

function normalizeMaskToUint8(maskData: Float32Array): Uint8Array {
    let min = Infinity
    let max = -Infinity

    for (let i = 0; i < maskData.length; i++) {
        const val = maskData[i]
        if (val < min) min = val
        if (val > max) max = val
    }

    const mask = new Uint8Array(maskData.length)
    const range = max - min
    if (range <= 1e-6) {
        return mask
    }

    for (let i = 0; i < maskData.length; i++) {
        mask[i] = Math.round(((maskData[i] - min) / range) * 255)
    }

    return mask
}

function applyHoleFillIfNeeded(
    mask: Uint8Array,
    width: number,
    height: number,
    fillHoles: RemoveBgFillHoles = 'auto'
): Uint8Array {
    if (fillHoles === false) return mask

    const fgThreshold = 48
    const total = width * height
    const visited = new Uint8Array(total)
    const queue = new Int32Array(total)
    let head = 0
    let tail = 0

    const enqueueIfBg = (idx: number) => {
        if (!visited[idx] && mask[idx] < fgThreshold) {
            visited[idx] = 1
            queue[tail++] = idx
        }
    }

    for (let x = 0; x < width; x++) {
        enqueueIfBg(x)
        enqueueIfBg((height - 1) * width + x)
    }
    for (let y = 1; y < height - 1; y++) {
        enqueueIfBg(y * width)
        enqueueIfBg(y * width + (width - 1))
    }

    while (head < tail) {
        const idx = queue[head++]
        const x = idx % width
        const y = (idx - x) / width
        if (x > 0) enqueueIfBg(idx - 1)
        if (x + 1 < width) enqueueIfBg(idx + 1)
        if (y > 0) enqueueIfBg(idx - width)
        if (y + 1 < height) enqueueIfBg(idx + width)
    }

    let fgCount = 0
    let holeCount = 0
    for (let i = 0; i < total; i++) {
        if (visited[i]) continue
        if (mask[i] >= fgThreshold) fgCount++
        else holeCount++
    }

    if (holeCount === 0) return mask

    // In 'auto' mode, only fill enclosed holes when the AI hollowed out a
    // line-art / flat-cartoon interior (large enclosed area relative to thin outline).
    if (fillHoles === 'auto' && holeCount / Math.max(1, fgCount) < 0.3) {
        return mask
    }

    const filled = new Uint8Array(mask)
    for (let i = 0; i < total; i++) {
        if (visited[i]) continue
        if (filled[i] < fgThreshold) {
            filled[i] = 255
        } else if (filled[i] < 255) {
            const x = i % width
            const y = (i - x) / width
            const touchesOuter =
                (x > 0 && visited[i - 1]) ||
                (x + 1 < width && visited[i + 1]) ||
                (y > 0 && visited[i - width]) ||
                (y + 1 < height && visited[i + width])
            if (!touchesOuter) {
                filled[i] = 255
            }
        }
    }

    return filled
}

function getMaskUncertaintyRatio(mask: Uint8Array): number {
    let uncertain = 0
    for (let i = 0; i < mask.length; i++) {
        const val = mask[i]
        if (val >= 38 && val <= 217) {
            uncertain++
        }
    }
    return uncertain / Math.max(1, mask.length)
}

function getBorderColorStats(
    rgb: Buffer,
    width: number,
    height: number
): {
    borderIndices: number[]
    bgR: number
    bgG: number
    bgB: number
    uniformRatio: number
} {
    const borderIndices: number[] = []
    for (let x = 0; x < width; x++) {
        borderIndices.push(x)
        borderIndices.push((height - 1) * width + x)
    }
    for (let y = 1; y < height - 1; y++) {
        borderIndices.push(y * width)
        borderIndices.push(y * width + (width - 1))
    }

    const rs = new Uint8Array(borderIndices.length)
    const gs = new Uint8Array(borderIndices.length)
    const bs = new Uint8Array(borderIndices.length)
    for (let i = 0; i < borderIndices.length; i++) {
        const o = borderIndices[i] * 3
        rs[i] = rgb[o]
        gs[i] = rgb[o + 1]
        bs[i] = rgb[o + 2]
    }
    rs.sort()
    gs.sort()
    bs.sort()
    const mid = Math.floor(borderIndices.length / 2)
    const bgR = rs[mid]
    const bgG = gs[mid]
    const bgB = bs[mid]

    let matching = 0
    for (const idx of borderIndices) {
        const o = idx * 3
        const dr = rgb[o] - bgR
        const dg = rgb[o + 1] - bgG
        const db = rgb[o + 2] - bgB
        if (Math.sqrt(dr * dr + dg * dg + db * db) <= 25) {
            matching++
        }
    }

    return {
        borderIndices,
        bgR,
        bgG,
        bgB,
        uniformRatio: matching / Math.max(1, borderIndices.length),
    }
}

function removeTinySpecks(
    alpha: Buffer,
    width: number,
    height: number,
    maxSpeckPixels: number = 16
): void {
    const total = width * height
    const seen = new Uint8Array(total)
    const queue = new Int32Array(total)

    for (let start = 0; start < total; start++) {
        if (seen[start] || alpha[start] === 0) continue

        let head = 0
        let tail = 0
        seen[start] = 1
        queue[tail++] = start

        while (head < tail) {
            const idx = queue[head++]
            const x = idx % width
            const y = (idx - x) / width
            if (x > 0 && !seen[idx - 1] && alpha[idx - 1] > 0) {
                seen[idx - 1] = 1
                queue[tail++] = idx - 1
            }
            if (x + 1 < width && !seen[idx + 1] && alpha[idx + 1] > 0) {
                seen[idx + 1] = 1
                queue[tail++] = idx + 1
            }
            if (y > 0 && !seen[idx - width] && alpha[idx - width] > 0) {
                seen[idx - width] = 1
                queue[tail++] = idx - width
            }
            if (
                y + 1 < height &&
                !seen[idx + width] &&
                alpha[idx + width] > 0
            ) {
                seen[idx + width] = 1
                queue[tail++] = idx + width
            }
        }

        if (tail <= maxSpeckPixels) {
            for (let i = 0; i < tail; i++) {
                alpha[queue[i]] = 0
            }
        }
    }
}

function buildOuterFloodMask(
    rgb: Buffer,
    width: number,
    height: number,
    tolerance: number = 32
): Buffer {
    const { borderIndices, bgR, bgG, bgB } = getBorderColorStats(
        rgb,
        width,
        height
    )

    const colorDist = (idx: number) => {
        const o = idx * 3
        const dr = rgb[o] - bgR
        const dg = rgb[o + 1] - bgG
        const db = rgb[o + 2] - bgB
        return Math.sqrt(dr * dr + dg * dg + db * db)
    }

    const total = width * height
    const visited = new Uint8Array(total)
    const queue = new Int32Array(total)
    let head = 0
    let tail = 0

    const enqueueIfMatch = (idx: number) => {
        if (!visited[idx] && colorDist(idx) <= tolerance) {
            visited[idx] = 1
            queue[tail++] = idx
        }
    }

    for (const idx of borderIndices) {
        enqueueIfMatch(idx)
    }

    while (head < tail) {
        const idx = queue[head++]
        const x = idx % width
        const y = (idx - x) / width
        if (x > 0) enqueueIfMatch(idx - 1)
        if (x + 1 < width) enqueueIfMatch(idx + 1)
        if (y > 0) enqueueIfMatch(idx - width)
        if (y + 1 < height) enqueueIfMatch(idx + width)
    }

    const feather = Math.max(12, Math.round(tolerance * 0.5))
    const maxTol = tolerance + feather
    const alpha = Buffer.alloc(total, 255)

    for (let i = 0; i < total; i++) {
        if (visited[i]) {
            alpha[i] = 0
            continue
        }
        const x = i % width
        const y = (i - x) / width
        const touchesBg =
            (x > 0 && visited[i - 1]) ||
            (x + 1 < width && visited[i + 1]) ||
            (y > 0 && visited[i - width]) ||
            (y + 1 < height && visited[i + width])
        if (touchesBg) {
            const dist = colorDist(i)
            if (dist < maxTol) {
                alpha[i] = Math.max(
                    0,
                    Math.min(
                        255,
                        Math.round(((dist - tolerance) / feather) * 255)
                    )
                )
            }
        }
    }

    removeTinySpecks(alpha, width, height)
    return alpha
}

async function formatOutput(
    rgbBuffer: Buffer,
    origWidth: number,
    origHeight: number,
    alphaMask: Buffer,
    options: RemoveBgOptions
): Promise<{ buffer: Buffer; width: number; height: number }> {
    const pixelCount = origWidth * origHeight
    const rgbaBuffer = Buffer.allocUnsafe(pixelCount * 4)
    for (let i = 0; i < pixelCount; i++) {
        const rgbIdx = i * 3
        const rgbaIdx = i * 4
        rgbaBuffer[rgbaIdx] = rgbBuffer[rgbIdx]
        rgbaBuffer[rgbaIdx + 1] = rgbBuffer[rgbIdx + 1]
        rgbaBuffer[rgbaIdx + 2] = rgbBuffer[rgbIdx + 2]
        rgbaBuffer[rgbaIdx + 3] = alphaMask[i]
    }

    let image = sharp(rgbaBuffer, {
        raw: { width: origWidth, height: origHeight, channels: 4 },
    })

    if (options.crop) {
        const pngWithAlpha = await image.png().toBuffer()
        try {
            let cropped = sharp(pngWithAlpha).trim()
            const margin = Math.max(0, Math.round(options.crop_margin ?? 0))
            if (margin > 0) {
                cropped = cropped.extend({
                    top: margin,
                    bottom: margin,
                    left: margin,
                    right: margin,
                    background: { r: 0, g: 0, b: 0, alpha: 0 },
                })
            }
            const croppedBuf = await cropped.png().toBuffer()
            image = sharp(croppedBuf)
        } catch {
            image = sharp(pngWithAlpha)
        }
    }

    const maxDimension = options.size
        ? SIZE_MAX_DIMENSION[options.size]
        : undefined
    if (maxDimension) {
        image = image.resize(maxDimension, maxDimension, {
            fit: 'inside',
            withoutEnlargement: true,
        })
    }

    const targetFormat =
        options.format && options.format !== 'auto' ? options.format : 'png'

    if (options.bg_color) {
        image = image.flatten({ background: options.bg_color })
    } else if (targetFormat === 'jpg') {
        image = image.flatten({ background: '#ffffff' })
    }

    if (targetFormat === 'jpg') {
        image = image.jpeg({ quality: 95 })
    } else if (targetFormat === 'webp') {
        image = image.webp({ quality: 95 })
    } else {
        image = image.png()
    }

    const { data, info } = await image.toBuffer({ resolveWithObject: true })

    if (options.outputFile) {
        await fsp.mkdir(path.dirname(options.outputFile), { recursive: true })
        await fsp.writeFile(options.outputFile, data)
    }

    return {
        buffer: data,
        width: info.width,
        height: info.height,
    }
}

export async function removeBackgroundFromImageBuffer(
    options: RemoveBgBufferOptions
): Promise<RemoveBgResult> {
    const {
        buffer,
        modelPath = DEFAULT_MODEL_PATH,
        modelUrl = DEFAULT_MODEL_URL,
    } = options

    const { data: origRgb, info: origInfo } = await sharp(buffer)
        .rotate()
        .removeAlpha()
        .toColorspace('srgb')
        .raw()
        .toBuffer({ resolveWithObject: true })

    let resizedMask: Buffer
    const mode = options.mode ?? 'auto'

    if (mode === 'flood') {
        resizedMask = buildOuterFloodMask(
            origRgb,
            origInfo.width,
            origInfo.height,
            options.tolerance ?? 32
        )
    } else {
        const resizedRgb = await sharp(origRgb, {
            raw: {
                width: origInfo.width,
                height: origInfo.height,
                channels: 3,
            },
        })
            .resize(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, {
                fit: 'fill',
                kernel: sharp.kernel.lanczos3,
            })
            .raw()
            .toBuffer()

        const session = await getSession(modelPath, modelUrl)
        const inputTensor = buildInputTensor(resizedRgb, MODEL_INPUT_SIZE)
        const inputName = session.inputNames[0]
        const outputName = session.outputNames[0]

        const outputs = await session.run({ [inputName]: inputTensor })
        resetIdleTimer()

        const outputTensor = outputs[outputName]
        const maskData = outputTensor.data as Float32Array
        const maskHeight = outputTensor.dims[outputTensor.dims.length - 2]
        const maskWidth = outputTensor.dims[outputTensor.dims.length - 1]
        const rawMaskUint8 = normalizeMaskToUint8(maskData)

        const shouldFallbackToFlood =
            mode === 'auto' &&
            getMaskUncertaintyRatio(rawMaskUint8) >= 0.15 &&
            getBorderColorStats(origRgb, origInfo.width, origInfo.height)
                .uniformRatio >= 0.85

        if (shouldFallbackToFlood) {
            resizedMask = buildOuterFloodMask(
                origRgb,
                origInfo.width,
                origInfo.height,
                options.tolerance ?? 32
            )
        } else {
            const maskUint8 = applyHoleFillIfNeeded(
                rawMaskUint8,
                maskWidth,
                maskHeight,
                options.fillHoles ?? 'auto'
            )

            resizedMask = await sharp(
                Buffer.from(
                    maskUint8.buffer,
                    maskUint8.byteOffset,
                    maskUint8.byteLength
                ),
                {
                    raw: { width: maskWidth, height: maskHeight, channels: 1 },
                }
            )
                .resize(origInfo.width, origInfo.height, { fit: 'fill' })
                .extractChannel(0)
                .raw()
                .toBuffer()
        }
    }

    const formatted = await formatOutput(
        origRgb,
        origInfo.width,
        origInfo.height,
        resizedMask,
        options
    )

    return {
        buffer: formatted.buffer,
        base64img: formatted.buffer.toString('base64'),
        width: formatted.width,
        height: formatted.height,
    }
}

export async function removeBackground(
    input: Buffer,
    options: RemoveBgOptions = {}
): Promise<Buffer> {
    const result = await removeBackgroundFromImageBuffer({
        ...options,
        buffer: input,
    })
    return result.buffer
}

export async function removeBackgroundFromImageBase64(
    options: RemoveBgBase64Options
): Promise<RemoveBgResult> {
    const cleaned = options.base64img.replace(/^data:image\/\w+;base64,/, '')
    return removeBackgroundFromImageBuffer({
        ...options,
        buffer: Buffer.from(cleaned, 'base64'),
    })
}

export async function removeBackgroundFromImageFile(
    options: RemoveBgFileOptions
): Promise<RemoveBgResult> {
    const buffer = await fsp.readFile(options.path)
    return removeBackgroundFromImageBuffer({
        ...options,
        buffer,
    })
}

export async function removeBackgroundFromImageUrl(
    options: RemoveBgUrlOptions
): Promise<RemoveBgResult> {
    const response = await axios.get<ArrayBuffer>(options.url, {
        responseType: 'arraybuffer',
        timeout: 30_000,
    })
    return removeBackgroundFromImageBuffer({
        ...options,
        buffer: Buffer.from(response.data),
    })
}
