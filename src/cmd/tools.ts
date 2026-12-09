import { WAMessage, WASocket } from 'baileys'
import { existsSync, readFileSync, unlink, writeFileSync } from 'node:fs'
import { actions } from '../handler.js'
import stringId from '../language.js'
import {
    LANGUAGES,
    addNote,
    deleteNote,
    getNotesList,
    initDatabase,
    mp3ToOpus,
    saveTextToSpeech,
    updateNote,
} from '../lib/_index.js'
import { menu } from '../menu.js'
import { HandlerFunction, MessageContext } from '../types.js'
import {
    addReminder,
    deleteAllReminders,
    deleteReminder,
    getAllReminders,
    getRemindersList,
    ReminderAttributes,
    updateReminder,
} from '../lib/reminder.js'
import { parseReminderInput } from '../lib/reminderParser.js'

export type ListItem = {
    text: string
    checked: boolean
}

type ListMemoryType = Map<string, ListItem[]>

type ListMessageKey = {
    key: WAMessage['key']
    timestamp: number
}

const ListMessageKeyCache = new Map<string, ListMessageKey>()

export const storeListMessageKey = (from: string, sent?: WAMessage) => {
    if (!sent?.key || !sent.messageTimestamp) return

    ListMessageKeyCache.set(from, {
        key: sent.key,
        timestamp: Number(sent.messageTimestamp),
    })
}

export const getListMessageKey = (from: string) => ListMessageKeyCache.get(from)

export default function registerToolsCommands() {
    initDatabase()

    gttsCmd()
    noteCreatorCmd()
    collectListCmd()
    sortListCmd()
    reminderCmd()
}

const noteCreatorCmd = () => {
    stringId.note = {
        hint: '📝 _Database catatan_',
        error: {
            noNote: () => '‼️ Catatan tidak ditemukan!',
            duplicate: () =>
                '‼️ Error atau Catatan dengan nama tersebut sudah ada!',
        },
        usage: (ctx: MessageContext) =>
            `📝 Simpan catatan dengan cara ➡️ ${ctx.prefix}addnote #nama <catatan>`,
    }

    menu.push({
        command: 'notes',
        hint: stringId.note.hint,
        alias: 'note, addnote, delnote, editnote',
        type: 'tools',
    })

    Object.assign(actions, {
        notes: noteHandler,
    })
}

const noteHandler: HandlerFunction = async (
    _wa: WASocket,
    _msg: WAMessage,
    ctx: MessageContext
) => {
    const { from, fromMe, participant, cmd, args } = ctx
    const noteName = args[0].toLowerCase().startsWith('#')
        ? args[0].toLowerCase()
        : `#${args[0].toLowerCase()}`
    const id = fromMe ? 'me' : participant ?? from
    const isEdit = cmd === 'editnote'

    switch (cmd) {
        case 'note':
        case 'notes':
            return handleNoteCommand(id, ctx)
        case 'addnote':
        case 'editnote':
            return handleAddEditNoteCommand(id, noteName, ctx, isEdit)
        case 'delnote':
            return handleDeleteNoteCommand(id, noteName, ctx)
        default:
            return
    }
}

async function handleNoteCommand(id: string, ctx: MessageContext) {
    const note = await getNotesList(id)
    if (note.length == 0) throw stringId.note.error.noNote()
    let noteList = '📝 Note List:\n'
    note.forEach((n) => {
        noteList += `· ${n}\n`
    })

    return ctx.reply(noteList.replace(/\n$/, ''))
}

async function handleAddEditNoteCommand(
    id: string,
    noteName: string,
    ctx: MessageContext,
    isEdit: boolean
) {
    let note: string
    if (ctx.isQuoted) {
        note =
            ctx.quotedMsg?.conversation ||
            ctx.quotedMsg?.extendedTextMessage?.text ||
            ''
    } else {
        if (ctx.args.length < 2) return ctx.reply(stringId.note.usage(ctx))
        note = ctx.args.slice(1).join(' ')
    }

    const { path, note: _note } = await handleMediaNotes(ctx, note, noteName)

    const res = await (isEdit ? updateNote : addNote)(id, noteName, _note, path)

    if (!res) {
        return ctx.reply(
            isEdit
                ? stringId.note.error.noNote()
                : stringId.note.error.duplicate()
        )
    }

    return ctx.reply(isEdit ? '✏️ Note edited!' : '📝 Note saved!')
}

async function handleMediaNotes(
    ctx: MessageContext,
    note: string,
    noteName: string
) {
    if (!ctx.isMedia) return { path: '', note }
    const mediaData = ctx.isQuoted
        ? await ctx.downloadQuoted()
        : await ctx.download()
    let ext
    if (ctx.isVideo) {
        ext = 'mp4'
        note =
            ctx.quotedMsg?.videoMessage?.caption ??
            ctx.args.slice(1).join(' ') ??
            ''
    } else {
        ext = 'jpg'
        note =
            ctx.quotedMsg?.imageMessage?.caption ??
            ctx.args.slice(1).join(' ') ??
            ''
    }
    const path = `data/saved_media/${ctx.from}_${noteName}.${ext}`
    writeFileSync(path, mediaData)
    return { path, note }
}

async function handleDeleteNoteCommand(
    id: string,
    noteName: string,
    ctx: MessageContext
) {
    const mediaPath = await deleteNote(id, noteName)
    if (mediaPath) unlink(mediaPath, (_) => _)
    return ctx.reply('🗑️ Note deleted!')
}

const gttsCmd = () => {
    stringId.say = {
        hint: '🗣️ _Google text to speech_',
        error: {
            lang: () => '‼️ Bahasa tidak disupport.',
        },
        usage: (ctx: MessageContext) =>
            `🗣️ ➡️ ${ctx.prefix}say <text>
🗣️ ➡️ ${ctx.prefix}tts <lang> <text>
🗣️ lang: ${ctx.prefix}tts lang`,
    }

    menu.push({
        command: 'say',
        hint: stringId.say.hint,
        alias: 'tts',
        type: 'tools',
    })

    Object.assign(actions, {
        say: gttsHandler,
    })
}

const gttsHandler: HandlerFunction = async (
    _wa: WASocket,
    _msg: WAMessage,
    ctx: MessageContext
) => {
    const { args, arg, replyVoiceNote, reactWait, reactSuccess, quotedMsg } =
        ctx
    if (arg == '' && quotedMsg == null) throw new Error(stringId.say.usage(ctx))

    let lang = 'id'
    let text = arg
    if (quotedMsg?.conversation) text = quotedMsg.conversation
    if (ctx.cmd == 'tts') {
        lang = args[0]
        if (lang == 'lang') {
            ctx.reply(`🗣️ Bahasa yang didukung: ${Object.keys(LANGUAGES)}`)
            return
        }

        text = args.slice(1).join(' ')
    }

    if (!LANGUAGES[lang]) throw new Error(stringId.say.error.lang())

    await reactWait()
    const filepath = `tmp/gtts_${_msg.key.id!}.mp3`
    await saveTextToSpeech({ filepath, text, lang })
    const opus = await mp3ToOpus(filepath)

    const sent = await replyVoiceNote(opus)
    await reactSuccess()

    unlink(filepath, (_) => _)
    unlink(opus, (_) => _)

    return sent
}

const collectListCmd = () => {
    stringId.collect_list = {
        hint: '📝 _CRUD Daftar/List_',
        error: {
            textOnly: () => '‼️ Hanya support text!',
        },
        usage: (ctx: MessageContext) => `📝 CRUD List.
➡️ ${ctx.prefix}${ctx.cmd} <nama list>`,
        info: () =>
            `*Reply List* dengan:
\`+[content]\` untuk add ke list
\`-[nomor]\` untuk remove dari list
\`e[nomor] [content]\` untuk edit item di list
\`x[nomor]\` untuk check/uncheck item
Gunakan sort <checked|unchecked|desc|asc> untuk mengurutkan list.

Gunakan comma untuk multi-row: \`+test, +tos, -1, -3, x7, x5\``,
    }

    menu.push({
        command: 'list',
        hint: stringId.collect_list.hint,
        type: 'tools',
        alias: 'cl',
    })

    Object.assign(actions, {
        list: collectListHandler,
    })
}

const sortListCmd = () => {
    menu.push({
        command: 'sort',
        hint: '↕️ _Sort daftar/list_',
        type: 'tools',
    })

    Object.assign(actions, {
        sort: sortListHandler,
    })
}

// [jid][title][content]
export const LIST_MEMORY_PATH = 'data/list_memory.json'
export const ListMemory: ListMemoryType = new Map()

// Ensure file exists and load data
if (!existsSync(LIST_MEMORY_PATH)) {
    writeFileSync(LIST_MEMORY_PATH, '{}', 'utf-8')
}

try {
    const data = readFileSync(LIST_MEMORY_PATH, 'utf-8')
    if (data) {
        const parsedData = JSON.parse(data)
        Object.entries(parsedData).forEach(([k, v]) => {
            if (!Array.isArray(v)) {
                ListMemory.set(k, [])
                return
            }

            ListMemory.set(
                k,
                v.map((item) => {
                    if (typeof item === 'string') {
                        return { text: item, checked: false }
                    }

                    if (item && typeof item === 'object') {
                        const text =
                            'text' in item && typeof item.text === 'string'
                                ? item.text
                                : ''
                        const checked =
                            'checked' in item ? Boolean(item.checked) : false

                        return { text, checked }
                    }

                    return { text: '', checked: false }
                })
            )
        })
    }
} catch (e) {
    console.error('Error loading list memory:', e)
}

const saveListMemory = () => {
    const obj: Record<string, ListItem[]> = Object.fromEntries(ListMemory)
    writeFileSync(LIST_MEMORY_PATH, JSON.stringify(obj, null, 2), 'utf-8')
}

// Save on process exit and at intervals
process.on('exit', saveListMemory)
process.on('SIGINT', () => {
    saveListMemory()
    process.exit()
})

setInterval(saveListMemory, 1000 * 60 * 15)

export const renderList = (ctx: MessageContext) => {
    const list = ListMemory.get(ctx.from) || []
    const titleText = list[0]?.text || ''
    const title = titleText.charAt(0).toUpperCase() + titleText.slice(1)

    let listText = `🧵 List: ${title}\n\n`
    list.forEach((l, i) => {
        if (i == 0) return
        const [firstLine, ...restLines] = l.text.split('\n')
        listText += `${l.checked ? '☒' : '☐'} ${i}. ${firstLine}\n`
        restLines.forEach((line) => {
            listText += `      ${line}\n`
        })
    })

    if (list.length == 0) {
        listText += '(kosong)\n'
    }

    return listText.replace(/\n$/, '')
}

const collectListHandler: HandlerFunction = async (
    _wa: WASocket,
    _msg: WAMessage,
    ctx: MessageContext
) => {
    const { arg, reply, send, reactWait, reactSuccess } = ctx
    const list = ListMemory.get(ctx.from) || []
    if (list.length == 0 && arg == '') throw stringId.collect_list.usage(ctx)
    await reactWait()

    if (arg == '') {
        const sent = await send(renderList(ctx))
        storeListMessageKey(ctx.from, sent)
        await send(stringId.collect_list.info?.() ?? '')
        reactSuccess()

        return sent
    }

    if (arg == 'end') {
        if (list.length == 0) {
            await reply('‼️ Tidak ada list yang sedang berjalan.')
            return
        }

        ListMemory.delete(ctx.from)
        reactSuccess()
        return send(`🏁 List ${list[0]?.text ?? ''} selesai!`)
    }

    if (list.length > 0) {
        return reply(
            `‼️ List sudah dimulai dengan nama *${
                list[0]?.text ?? ''
            }*.\nKirim \`${
                ctx.prefix
            }list end\` untuk mengakhiri list sebelum memulai yang baru.`
        )
    }

    const title = arg.replace(/list/i, '').trim()
    const listName = title.charAt(0).toUpperCase() + title.slice(1)
    list.push({ text: listName, checked: false })
    ListMemory.set(ctx.from, list)

    reactSuccess()

    const sent = await send(`🧵 List: ${listName}!\n☐ 1.\n`)

    storeListMessageKey(ctx.from, sent)
    return await reply(stringId.collect_list.info?.() ?? '')
}

const sortListHandler: HandlerFunction = async (
    _wa: WASocket,
    _msg: WAMessage,
    ctx: MessageContext
) => {
    const list = ListMemory.get(ctx.from)
    if (!list?.length) {
        return ctx.reply('‼️ Tidak ada list yang sedang berjalan.')
    }

    const mode = ctx.args[0]?.toLowerCase()
    if (!['checked', 'unchecked', 'desc', 'asc'].includes(mode ?? '')) {
        return ctx.reply(
            `Gunakan: ${ctx.prefix}sort <checked|unchecked|desc|asc>`
        )
    }

    const compareText = (a: ListItem, b: ListItem) =>
        a.text.toLowerCase().localeCompare(b.text.toLowerCase())
    const items = list.slice(1)

    if (mode === 'checked') {
        items.sort(
            (a, b) => Number(b.checked) - Number(a.checked) || compareText(a, b)
        )
    } else if (mode === 'unchecked') {
        items.sort(
            (a, b) => Number(a.checked) - Number(b.checked) || compareText(a, b)
        )
    } else {
        items.sort((a, b) =>
            mode === 'desc' ? compareText(b, a) : compareText(a, b)
        )
    }

    ListMemory.set(ctx.from, [list[0], ...items])
    await ctx.reactSuccess()
    const sent = await ctx.send(renderList(ctx))
    storeListMessageKey(ctx.from, sent)
    return sent
}

const reminderCmd = () => {
    stringId.reminder = {
        hint: '⏰ _Set a reminder message using cronjob_',
        error: {
            invalidFormat: () =>
                '‼️ Format salah! Gunakan format bebas atau terstruktur, contoh:\n' +
                '• tiap hari kerja, <pesan>\n' +
                '• 10 des 2026 jam 10:00 <pesan>\n' +
                '• besok jam 10, <pesan>\n' +
                '• 30 menit lagi, <pesan>\n' +
                '• <YYYY-MM-DD> <HH:MM> <pesan>\n' +
                '• <HH:MM> <pesan>\n' +
                '• every <daily|weekly|monthly|senin,rabu> <HH:MM> <pesan>\n' +
                '💡 Bisa juga reply/quote pesan teks, lalu kirim jadwalnya saja (misal: tiap hari kerja jam 5)',
            pastDate: () => '‼️ Tanggal/waktu sudah lewat!',
            noReminders: () => '‼️ Tidak ada reminder yang aktif!',
            invalidDays: () =>
                '‼️ Hari tidak valid! Gunakan: senin, selasa, rabu, kamis, jumat, sabtu, minggu',
            ownerOnly: () => '‼️ Command ini hanya untuk owner!',
            notFound: () => '‼️ Reminder tidak ditemukan!',
        },
        usage: (
            ctx: MessageContext
        ) => `⏰ ➡️ ${ctx.prefix}remind tiap hari kerja, <pesan>
⏰ ➡️ ${ctx.prefix}remind 10 des 2026 jam 10:00 <pesan>
⏰ ➡️ ${ctx.prefix}remind besok jam 10, <pesan>
⏰ ➡️ ${ctx.prefix}remind 30 menit lagi, <pesan>
⏰ ➡️ ${ctx.prefix}remind <YYYY-MM-DD> <HH:MM> <pesan>
⏰ ➡️ ${ctx.prefix}remind <HH:MM> <pesan>
⏰ ➡️ ${ctx.prefix}remind every <daily|weekly|monthly|senin,rabu> <HH:MM> <pesan>
⏰ ➡️ Reply/quote pesan teks lalu kirim ${ctx.prefix}remind <jadwal>
⏰ ➡️ ${ctx.prefix}reminders
⏰ ➡️ ${ctx.prefix}delreminder <id>
⏰ ➡️ ${ctx.prefix}delallreminders
⏰ ➡️ ${ctx.prefix}updatereminder <id> [format sama seperti remind]`,
    }

    menu.push({
        command: 'reminders',
        hint: stringId.reminder.hint,
        alias: 'remind, delreminder, delallreminders, updatereminder',
        type: 'tools',
    })

    Object.assign(actions, {
        reminders: reminderHandler,
    })
}

// Helper: Format date for display
const formatReminderDate = (date: Date): string => {
    return date.toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
    })
}

// Helper: Format repeat info for display
const formatRepeatInfo = (
    repeatType: string,
    repeatDays: number[] | null | string,
    repeatInterval: number = 1
): string => {
    if (repeatType === 'custom_days' && repeatDays) {
        // Handle case where repeatDays might be a JSON string from SQLite
        const daysArray: number[] =
            typeof repeatDays === 'string' ? JSON.parse(repeatDays) : repeatDays

        const sorted = [...daysArray].sort((a, b) => a - b)
        if (sorted.join(',') === '1,2,3,4,5') {
            return ' (setiap hari kerja)'
        }
        if (sorted.join(',') === '0,6') {
            return ' (setiap akhir pekan)'
        }

        const dayNames = [
            'Minggu',
            'Senin',
            'Selasa',
            'Rabu',
            'Kamis',
            'Jumat',
            'Sabtu',
        ]
        const daysList = sorted.map((d: number) => dayNames[d]).join(', ')
        return ` (setiap ${daysList})`
    } else if (repeatType !== 'none') {
        if (repeatInterval > 1) {
            const unitMap: Record<string, string> = {
                daily: 'hari',
                weekly: 'minggu',
                monthly: 'bulan',
            }
            const unit = unitMap[repeatType] ?? repeatType
            return ` (setiap ${repeatInterval} ${unit})`
        }
        return ` (${repeatType})`
    }
    return ''
}

// Helper: Extract text content from quoted text message only
const getQuotedTextMessage = (ctx: MessageContext): string => {
    return (
        ctx.quotedMsg?.conversation ||
        ctx.quotedMsg?.extendedTextMessage?.text ||
        ''
    ).trim()
}

// Handle: Update reminder (owner only)
const handleUpdateReminder = async (
    ctx: MessageContext
): Promise<WAMessage | undefined> => {
    const { from, arg, reply } = ctx

    // Check if user is owner
    const isOwner =
        from === process.env.OWNER_JID || from === process.env.OWNER_LID

    if (!isOwner) {
        return reply(stringId.reminder.error.ownerOnly())
    }

    // Parse ID and remaining reminder expression
    const match = arg.trim().match(/^(\d+)\s+([\s\S]+)$/)
    if (!match) {
        return reply(stringId.reminder.usage(ctx))
    }

    const id = Number.parseInt(match[1], 10)
    const quotedText = getQuotedTextMessage(ctx)
    const parsed = parseReminderInput(match[2], new Date(), quotedText)
    if (!parsed.ok) {
        return reply(
            parsed.error === 'past_date'
                ? stringId.reminder.error.pastDate()
                : stringId.reminder.error.invalidFormat()
        )
    }

    const { nextRunAt, repeatType, repeatInterval, repeatDays, message } =
        parsed.data

    // Update reminder
    const success = await updateReminder(
        id,
        message,
        nextRunAt,
        repeatType,
        repeatInterval,
        repeatDays
    )

    if (!success) {
        return reply(stringId.reminder.error.notFound())
    }

    // Format response
    const formattedDate = formatReminderDate(nextRunAt)
    const repeatInfo = formatRepeatInfo(repeatType, repeatDays, repeatInterval)

    return reply(
        `✅ Reminder updated\n` +
            `[ID: ${id}]${repeatInfo}\n` +
            `📅 ${formattedDate}\n` +
            `💬 ${message}`
    )
}

// Handle: Create reminder
const handleCreateReminder = async (
    ctx: MessageContext
): Promise<WAMessage | undefined> => {
    const { from, arg, reply } = ctx

    const quotedText = getQuotedTextMessage(ctx)
    const parsed = parseReminderInput(arg, new Date(), quotedText)
    if (!parsed.ok) {
        return reply(
            parsed.error === 'past_date'
                ? stringId.reminder.error.pastDate()
                : stringId.reminder.error.invalidFormat()
        )
    }

    const { nextRunAt, repeatType, repeatInterval, repeatDays, message } =
        parsed.data

    // Create reminder
    const reminder = await addReminder(
        from,
        message,
        nextRunAt,
        repeatType,
        repeatInterval,
        repeatDays
    )

    if (!reminder) {
        return reply('‼️ Error creating reminder!')
    }

    // Format response
    const formattedDate = formatReminderDate(nextRunAt)
    const repeatInfo = formatRepeatInfo(repeatType, repeatDays, repeatInterval)

    return reply(
        `✅ Reminder set\n` +
            `[ID: ${reminder.id}]${repeatInfo}\n` +
            `📅 ${formattedDate}\n` +
            `💬 ${message}`
    )
}

// Helper: Format reminder entry for list display
const formatReminderEntry = async (
    r: ReminderAttributes,
    isOwner: boolean,
    wa: WASocket,
    mentions: string[]
): Promise<string> => {
    const formattedDate = formatReminderDate(new Date(r.nextRunAt))
    const repeatInfo = formatRepeatInfo(
        r.repeatType,
        r.repeatDays,
        r.repeatInterval
    )

    let entry = `*[ID ${r.id}]${repeatInfo}*\n`
    entry += `📅 ${formattedDate}\n`
    entry += `💬 ${r.message}\n`

    if (isOwner) {
        if (r.from.endsWith('@g.us')) {
            try {
                const groupMetadata = await wa.groupMetadata(r.from)
                entry += `👥 Group: ${groupMetadata.subject}\n`
            } catch {
                entry += `👥 Group: ${r.from}\n`
            }
        } else {
            entry += `👤 From: @${r.from.split('@')[0]}\n`
            if (!mentions.includes(r.from)) {
                mentions.push(r.from)
            }
        }
    }

    entry += '\n'
    return entry
}

// Handle: List reminders
const handleListReminders = async (
    ctx: MessageContext,
    wa: WASocket
): Promise<WAMessage | undefined> => {
    const { from, reply, expiration } = ctx

    const isOwner =
        from === process.env.OWNER_JID || from === process.env.OWNER_LID

    const reminders = isOwner
        ? await getAllReminders()
        : await getRemindersList(from)

    if (reminders.length === 0) {
        return reply(stringId.reminder.error.noReminders())
    }

    let list = isOwner ? '⏰ *All Reminders:*\n\n' : '⏰ *Your Reminders:*\n\n'
    const mentions: string[] = []

    for (const r of reminders) {
        list += await formatReminderEntry(r, isOwner, wa, mentions)
    }

    if (isOwner && mentions.length > 0) {
        return wa.sendMessage(
            from,
            { text: list.trim(), mentions },
            { ephemeralExpiration: expiration! }
        )
    }

    return reply(list.trim())
}

// Handle: Delete single reminder
const handleDeleteReminder = async (
    ctx: MessageContext
): Promise<WAMessage | undefined> => {
    const { arg, reply } = ctx
    const id = Number.parseInt(arg)

    if (Number.isNaN(id)) return reply(stringId.reminder.usage(ctx))

    const success = await deleteReminder(id)
    return reply(
        success
            ? `✅ Reminder ID ${id} deleted!`
            : `‼️ Reminder ID ${id} not found!`
    )
}

// Handle: Delete all reminders
const handleDeleteAllReminders = async (
    ctx: MessageContext
): Promise<WAMessage | undefined> => {
    const { from, reply } = ctx
    const success = await deleteAllReminders(from)

    return reply(
        success
            ? '✅ All your reminders have been deleted!'
            : '‼️ You have no reminders to delete!'
    )
}

// Main handler
const reminderHandler: HandlerFunction = async (
    _wa: WASocket,
    _msg: WAMessage,
    ctx: MessageContext
) => {
    const { cmd, arg, reply } = ctx

    switch (cmd) {
        case 'remind':
            if (!arg) return reply(stringId.reminder.usage(ctx))
            return handleCreateReminder(ctx)

        case 'reminders':
            return handleListReminders(ctx, _wa)

        case 'delreminder':
            return handleDeleteReminder(ctx)

        case 'delallreminders':
            return handleDeleteAllReminders(ctx)

        case 'updatereminder':
            if (!arg) return reply(stringId.reminder.usage(ctx))
            return handleUpdateReminder(ctx)

        default:
            return
    }
}
