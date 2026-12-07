import BetterSqlite3 from 'better-sqlite3'

const OPEN_READONLY = 1
const OPEN_READWRITE = 2
const OPEN_CREATE = 4

type Bindings = unknown[] | Record<string, unknown>
type Callback = (this: Statement, error: Error | null, rows?: unknown[]) => void

class Statement {
    constructor(
        public lastID: number | bigint = 0,
        public changes: number = 0
    ) {}
}

class Database {
    readonly filename: string
    private database?: BetterSqlite3.Database

    constructor(
        filename: string,
        mode: number,
        callback: (error: Error | null) => void
    ) {
        this.filename = filename
        let error: Error | null = null
        try {
            this.database = new BetterSqlite3(filename, {
                readonly: Boolean(mode & OPEN_READONLY),
                fileMustExist: !(mode & OPEN_CREATE),
            })
        } catch (cause) {
            error = cause instanceof Error ? cause : new Error(String(cause))
        }
        queueMicrotask(() => callback(error))
    }

    serialize(callback: () => void): void {
        callback()
    }

    run(
        sql: string,
        bindings?: Bindings | Callback,
        callback?: Callback
    ): void {
        this.execute(sql, bindings, callback, false)
    }

    all(
        sql: string,
        bindings?: Bindings | Callback,
        callback?: Callback
    ): void {
        this.execute(sql, bindings, callback, true)
    }

    close(callback?: (error: Error | null) => void): void {
        try {
            this.getDatabase().close()
        } catch (cause) {
            if (!callback) throw cause
            const error =
                cause instanceof Error ? cause : new Error(String(cause))
            queueMicrotask(() => callback(error))
            return
        }
        if (callback) queueMicrotask(() => callback(null))
    }

    private getDatabase(): BetterSqlite3.Database {
        if (!this.database) throw new Error('SQLite database is not open')
        return this.database
    }

    private execute(
        sql: string,
        bindings: Bindings | Callback | undefined,
        callback: Callback | undefined,
        returnRows: boolean
    ): void {
        if (typeof bindings === 'function') {
            callback = bindings
            bindings = undefined
        }

        const metadata = new Statement()
        let rows: unknown[] | undefined
        let error: Error | null = null
        try {
            const statement = this.getDatabase().prepare(sql)
            const parameters = Array.isArray(bindings)
                ? bindings
                : bindings
                  ? Object.fromEntries(
                        Object.entries(bindings).map(([key, value]) => [
                            key.replace(/^[$:@]/, ''),
                            value,
                        ])
                    )
                  : []
            if (statement.reader) {
                rows = statement.all(parameters)
            } else {
                const result = statement.run(parameters)
                metadata.lastID = result.lastInsertRowid
                metadata.changes = result.changes
                if (returnRows) rows = []
            }
        } catch (cause) {
            if (!callback) throw cause
            error = cause instanceof Error ? cause : new Error(String(cause))
        }
        if (callback) {
            const done = callback
            queueMicrotask(() => done.call(metadata, error, rows))
        }
    }
}

export const sqliteAdapter = {
    Database,
    OPEN_READONLY,
    OPEN_READWRITE,
    OPEN_CREATE,
}
