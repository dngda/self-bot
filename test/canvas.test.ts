import { createCanvas, loadImage } from '@napi-rs/canvas'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { Sticker, StickerTypes, extractMetadata } from 'wa-sticker-formatter'
import { createMeme, textToPicture } from '../src/lib/canvas.js'

describe('createMeme', () => {
    test('renders text onto an image without changing its dimensions', async () => {
        const source = createCanvas(320, 180)
        const sourceContext = source.getContext('2d')
        sourceContext.fillStyle = 'red'
        sourceContext.fillRect(0, 0, 320, 180)

        const result = await createMeme('TOP TEXT', 'BOTTOM TEXT', source.toBuffer('image/png'))
        const resultImage = await loadImage(result)

        expect(result.subarray(0, 8).toString('hex')).toBe(
            '89504e470d0a1a0a'
        )
        expect(resultImage.width).toBe(320)
        expect(resultImage.height).toBe(180)
    })

    test('accepts placeholder text', async () => {
        const source = createCanvas(64, 64).toBuffer('image/png')

        await expect(createMeme('_', '_', source)).resolves.toBeInstanceOf(
            Buffer
        )
    })

    test('renders text stickers with a transparent background', async () => {
        const image = await loadImage(await textToPicture('HELLO WORLD', 'white', 'red'))
        expect(image.width).toBe(512)
        expect(image.height).toBe(512)
        const canvas = createCanvas(512, 512)
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0)
        const pixels = context.getImageData(0, 0, 512, 512).data
        expect(pixels[3]).toBe(0)
        expect(pixels.some((value, index) => index % 4 === 3 && value > 0)).toBe(true)
    })

    test.each([StickerTypes.FULL, StickerTypes.CROPPED, StickerTypes.ROUNDED])(
        'creates %s stickers with metadata using the shared sharp version',
        async (type) => {
            const source = createCanvas(32, 24).toBuffer('image/png')
            const sticker = await new Sticker(source, { type, pack: 'pack', author: 'author' }).build()
            const image = await sharp(sticker).metadata()
            expect(image).toMatchObject({ format: 'webp', width: 512, height: 512 })
            expect(await extractMetadata(sticker)).toMatchObject({
                'sticker-pack-name': 'pack',
                'sticker-pack-publisher': 'author',
            })
        }
    )

    test('preserves animated sticker frames', async () => {
        const gif = Buffer.from(
            '47494638396101000100800000000000ffffff21f904000a0000002c000000000100010000020244010021f904000a0000002c00000000010001000002024c01003b',
            'hex'
        )
        const sticker = await new Sticker(gif, { type: StickerTypes.FULL }).build()
        const image = await sharp(sticker, { animated: true }).metadata()
        expect(image).toMatchObject({ format: 'webp', pages: 2, pageHeight: 512 })
    })

    test('loads one sharp library without duplicate Objective-C classes', () => {
        const result = spawnSync(process.execPath, ['-e', `
            const { createRequire } = require('node:module')
            const { realpathSync } = require('node:fs')
            const stickerRequire = createRequire(require.resolve('wa-sticker-formatter'))
            if (realpathSync(require.resolve('sharp')) !== realpathSync(stickerRequire.resolve('sharp'))) {
                throw new Error('Multiple sharp versions loaded')
            }
            require('@napi-rs/canvas')
            require('sharp')
            require('wa-sticker-formatter')
        `], { encoding: 'utf8' })
        expect(result.error).toBeUndefined()
        expect(result.status).toBe(0)
        expect(result.stderr).not.toContain('GNotificationCenterDelegate')
    })
})