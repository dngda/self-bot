import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { QueryTypes } from 'sequelize'
import { initDatabase, sequelize } from '../src/lib/database.js'
import { addNote, deleteNote, getNote, getNotesList, updateNote } from '../src/lib/note.js'
import {
    addReminder,
    deleteReminder,
    getRemindersList,
    updateReminder,
} from '../src/lib/reminder.js'

const directory = mkdtempSync(join(tmpdir(), 'self-bot-db-test-'))
const storage = join(directory, 'app.sqlite')

beforeAll(async () => {
    const legacy = new BetterSqlite3(storage)
    legacy.exec(`
        CREATE TABLE notes (
            \`from\` VARCHAR(128) NOT NULL,
            title VARCHAR(128) NOT NULL,
            content TEXT NOT NULL,
            media VARCHAR(128),
            createdAt DATETIME NOT NULL,
            updatedAt DATETIME NOT NULL,
            PRIMARY KEY (\`from\`, title)
        );
        INSERT INTO notes VALUES ('chat', 'old', 'existing', NULL,
            '2026-01-01 00:00:00.000 +00:00', '2026-01-01 00:00:00.000 +00:00');
    `)
    legacy.close()
    sequelize.options.storage = storage
    await initDatabase()
})

afterAll(async () => {
    await sequelize.close()
    rmSync(directory, { recursive: true, force: true })
})

test('preserves existing notes and supports note operations', async () => {
    expect((await getNote('chat', 'old'))?.content).toBe('existing')
    expect((await addNote('chat', 'new', 'hello', 'image.png'))?.title).toBe('new')
    expect(await getNotesList('chat')).toEqual(['new', 'old'])
    expect(await updateNote('chat', 'new', 'updated', 'image.png')).toBe(true)
    expect((await getNote('chat', 'new'))?.content).toBe('updated')
    expect(await deleteNote('chat', 'new')).toBe('image.png')
    expect(await getNote('chat', 'new')).toBeNull()
})

test('persists reminder dates, JSON and update/delete results', async () => {
    const date = new Date('2027-01-01T10:00:00Z')
    const reminder = await addReminder('chat', 'first', date, 'custom_days', 1, [1, 4])
    expect(reminder?.id).toBeGreaterThan(0)
    if (!reminder) throw new Error('Reminder was not created')

    expect(await updateReminder(reminder.id, 'changed', date, 'custom_days', 1, [2, 5])).toBe(true)
    const [saved] = await getRemindersList('chat')
    expect(saved.message).toBe('changed')
    expect(new Date(saved.nextRunAt).toISOString()).toBe(date.toISOString())
    expect(saved.repeatDays).toEqual([2, 5])
    expect(await deleteReminder(reminder.id)).toBe(true)
    expect(await deleteReminder(reminder.id)).toBe(false)
})

test('supports parameterized queries, rollback and constraint errors', async () => {
    await expect(sequelize.transaction(async (transaction) => {
        await sequelize.query(
            'INSERT INTO notes (`from`, title, content, createdAt, updatedAt) VALUES ($from, $title, $content, $date, $date)',
            {
                bind: { from: 'chat', title: 'rollback', content: 'temporary', date: '2026-01-01' },
                transaction,
            }
        )
        throw new Error('rollback')
    })).rejects.toThrow('rollback')
    expect(await getNote('chat', 'rollback')).toBeNull()
    const rows = await sequelize.query<{ content: string }>(
        'SELECT content FROM notes WHERE title = $title',
        { bind: { title: 'old' }, type: QueryTypes.SELECT }
    )
    expect(rows).toEqual([{ content: 'existing' }])
    const positional = await sequelize.query<{ title: string }>(
        'SELECT title FROM notes WHERE `from` = $1 AND title = $2',
        { bind: ['chat', 'old'], type: QueryTypes.SELECT }
    )
    expect(positional).toEqual([{ title: 'old' }])
    await expect(sequelize.query(
        'INSERT INTO notes SELECT * FROM notes WHERE title = $title',
        { bind: { title: 'old' } }
    )).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' })
})
