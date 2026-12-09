export type RepeatType =
    | 'none'
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'custom_days'

export interface ParsedReminder {
    nextRunAt: Date
    repeatType: RepeatType
    repeatInterval: number
    repeatDays: number[] | null
    message: string
}

export type ParseReminderError = 'invalid_format' | 'past_date'

export type ParseReminderResult =
    | { ok: true; data: ParsedReminder }
    | { ok: false; error: ParseReminderError }

type DayPeriod = 'subuh' | 'pagi' | 'siang' | 'sore' | 'magrib' | 'malam'

interface ParsedTime {
    hour: number
    minute: number
    explicit: boolean
}

const DEFAULT_HOUR = 9
const DEFAULT_MINUTE = 0

const PERIOD_DEFAULTS: Record<DayPeriod, [number, number]> = {
    subuh: [5, 0],
    pagi: [8, 0],
    siang: [12, 0],
    sore: [16, 0],
    magrib: [18, 0],
    malam: [20, 0],
}

const PERIOD_ALIASES: Record<string, DayPeriod> = {
    subuh: 'subuh',
    pagi: 'pagi',
    siang: 'siang',
    sore: 'sore',
    petang: 'sore',
    magrib: 'magrib',
    maghrib: 'magrib',
    malam: 'malam',
    malem: 'malam',
}

const FULL_DAY_MAP: Record<string, number> = {
    minggu: 0,
    ahad: 0,
    sunday: 0,
    senin: 1,
    monday: 1,
    selasa: 2,
    tuesday: 2,
    rabu: 3,
    wednesday: 3,
    kamis: 4,
    thursday: 4,
    jumat: 5,
    "jum'at": 5,
    friday: 5,
    sabtu: 6,
    saturday: 6,
}

const SHORT_DAY_MAP: Record<string, number> = {
    min: 0,
    sun: 0,
    sen: 1,
    mon: 1,
    sel: 2,
    tue: 2,
    rab: 3,
    wed: 3,
    kam: 4,
    thu: 4,
    jum: 5,
    fri: 5,
    sab: 6,
    sat: 6,
}

const ALL_DAY_MAP: Record<string, number> = {
    ...FULL_DAY_MAP,
    ...SHORT_DAY_MAP,
}

const MONTH_MAP: Record<string, number> = {
    jan: 1,
    januari: 1,
    january: 1,
    feb: 2,
    februari: 2,
    february: 2,
    peb: 2,
    pebruari: 2,
    mar: 3,
    maret: 3,
    march: 3,
    apr: 4,
    april: 4,
    mei: 5,
    may: 5,
    jun: 6,
    juni: 6,
    june: 6,
    jul: 7,
    juli: 7,
    july: 7,
    agu: 8,
    agt: 8,
    agst: 8,
    agustus: 8,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    okt: 10,
    oktober: 10,
    oct: 10,
    october: 10,
    nov: 11,
    nop: 11,
    november: 11,
    nopember: 11,
    des: 12,
    desember: 12,
    dec: 12,
    december: 12,
}

const WORKDAYS = [1, 2, 3, 4, 5]
const WEEKEND_DAYS = [0, 6]

// Boundary after a schedule token: whitespace, comma/semicolon, colon not followed by digit,
// en/em dash, hyphen not followed by word char, or end of string.
const TOKEN_END = '(?=\\s|[,;]|:(?!\\d)|[–—]|-(?!\\w)|$)'

const isValidCalendarDate = (
    year: number,
    month: number,
    day: number
): boolean => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false
    const d = new Date(year, month - 1, day)
    return (
        d.getFullYear() === year &&
        d.getMonth() === month - 1 &&
        d.getDate() === day
    )
}

const buildClampedMonthlyDate = (
    year: number,
    monthIndex: number,
    dayOfMonth: number,
    hour: number,
    minute: number
): Date => {
    const targetMonthDate = new Date(year, monthIndex, 1)
    const targetYear = targetMonthDate.getFullYear()
    const normalizedMonth = targetMonthDate.getMonth()
    const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate()
    const clampedDay = Math.min(dayOfMonth, lastDay)
    return new Date(targetYear, normalizedMonth, clampedDay, hour, minute, 0, 0)
}

const applyPeriodToHour = (
    hour: number,
    period: DayPeriod | 'am' | 'pm' | null
): number | null => {
    if (hour < 0 || hour > 23) return null
    if (!period) return hour

    if (period === 'am') {
        if (hour < 1 || hour > 12) return null
        return hour === 12 ? 0 : hour
    }
    if (period === 'pm') {
        if (hour < 1 || hour > 12) return null
        return hour === 12 ? 12 : hour + 12
    }
    if (hour >= 13) return hour

    switch (period) {
        case 'subuh':
        case 'pagi':
            return hour === 12 ? 0 : hour
        case 'siang':
            if (hour >= 1 && hour <= 5) return hour + 12
            return hour
        case 'sore':
        case 'magrib':
            if (hour >= 1 && hour <= 11) return hour + 12
            return hour
        case 'malam':
            if (hour === 12) return 0
            if (hour >= 6 && hour <= 11) return hour + 12
            return hour
    }
}

const applySetengahHour = (
    rawHour: number,
    period: DayPeriod | 'am' | 'pm' | null
): number | null => {
    if (rawHour < 1 || rawHour > 24) return null

    let adjusted = rawHour
    if (period === 'am') {
        if (rawHour > 12) return null
        adjusted = rawHour
    } else if (period === 'pm') {
        if (rawHour > 12) return null
        adjusted = rawHour === 12 ? 12 : rawHour + 12
    } else if (period === 'siang') {
        if (rawHour >= 1 && rawHour <= 5) adjusted = rawHour + 12
    } else if (period === 'sore' || period === 'magrib') {
        if (rawHour >= 1 && rawHour <= 11) adjusted = rawHour + 12
    } else if (period === 'malam') {
        if (rawHour === 12) adjusted = 24
        else if (rawHour >= 6 && rawHour <= 11) adjusted = rawHour + 12
    }

    const resultHour = adjusted - 1
    if (resultHour < 0 || resultHour > 23) return null
    return resultHour
}

const calculateNextCustomDay = (
    baseDate: Date,
    repeatDays: number[],
    now: Date
): Date => {
    const nextRun = new Date(baseDate)

    if (nextRun <= now) {
        nextRun.setDate(nextRun.getDate() + 1)
    }

    for (let i = 0; i < 7; i++) {
        if (repeatDays.includes(nextRun.getDay())) {
            return nextRun
        }
        nextRun.setDate(nextRun.getDate() + 1)
    }

    return nextRun
}

const expandDayRange = (startDay: number, endDay: number): number[] => {
    const result: number[] = []
    let current = startDay
    for (let i = 0; i < 7; i++) {
        result.push(current)
        if (current === endDay) break
        current = (current + 1) % 7
    }
    return [...new Set(result)].sort((a, b) => a - b)
}

const matchPeriodWord = (
    str: string
): { period: DayPeriod; consumed: number } | null => {
    const m = str.match(
        /^(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m)(?=\s|[,;]|:(?!\d)|$)/i
    )
    if (!m) return null
    const period = PERIOD_ALIASES[m[1].toLowerCase()]
    if (!period) return null
    return { period, consumed: m[0].length }
}

const consumeOptionalTimezone = (str: string): number => {
    const m = str.match(new RegExp(`^\\s+(?:wib|wita|wit)${TOKEN_END}`, 'i'))
    return m ? m[0].length : 0
}

const looksLikeTimeAttempt = (str: string): boolean => {
    return (
        /^(?:(?:pada\s+)?(?:jam|pukul|pkl?\.?|at)|@)\s*(?:(?:setengah|stgh\.?)\s+)?\d/i.test(
            str
        ) ||
        /^\d{1,2}[:.]\d{2}(?:\s*(?:am|pm))?(?=\s|[,;]|:(?!\d)|[–—]|-(?!\w)|$)/i.test(
            str
        ) ||
        /^\d{1,2}\s*(?:am|pm)(?=\s|[,;]|:(?!\d)|[–—]|-(?!\w)|$)/i.test(str)
    )
}

/**
 * Try to parse an explicit time expression at the start of `str`.
 */
const matchExplicitTime = (
    str: string,
    periodHint: DayPeriod | null
): { time: ParsedTime; consumed: number } | null => {
    let offset = 0
    const prefixMatch = str.match(
        /^(?:(?:pada\s+)?(?:jam|pukul|pkl?\.?|at)|@)\s*/i
    )
    const hasPrefix = Boolean(prefixMatch)
    if (prefixMatch) {
        offset = prefixMatch[0].length
    }

    const rest = str.slice(offset)

    // Pattern 1: "setengah <H>" (with prefix or followed by period)
    const setengahMatch = rest.match(
        new RegExp(`^(?:setengah|stgh\\.?)\\s+(\\d{1,2})${TOKEN_END}`, 'i')
    )
    if (setengahMatch) {
        const rawHour = Number.parseInt(setengahMatch[1], 10)
        let consumed = offset + setengahMatch[0].length
        let trailingPeriod: DayPeriod | 'am' | 'pm' | null = null

        const periodAfter = str
            .slice(consumed)
            .match(
                /^\s+(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m|am|pm)(?=\s|[,;]|:(?!\d)|$)/i
            )
        if (periodAfter) {
            const p = periodAfter[1].toLowerCase()
            trailingPeriod = p === 'am' || p === 'pm' ? p : PERIOD_ALIASES[p]
            consumed += periodAfter[0].length
        }

        if (!hasPrefix && !trailingPeriod) {
            return null
        }

        const hour = applySetengahHour(rawHour, trailingPeriod ?? periodHint)
        if (hour === null) return null

        consumed += consumeOptionalTimezone(str.slice(consumed))
        return {
            time: { hour, minute: 30, explicit: true },
            consumed,
        }
    }

    // Pattern 2: HH:MM or HH.MM (with optional :SS, am/pm, or period)
    const hmMatch = rest.match(
        new RegExp(
            `^(\\d{1,2})[:.](\\d{2})(?::\\d{2})?(?:\\s*(am|pm)${TOKEN_END})?${TOKEN_END}`,
            'i'
        )
    )
    if (hmMatch) {
        const rawHour = Number.parseInt(hmMatch[1], 10)
        const minute = Number.parseInt(hmMatch[2], 10)
        if (minute < 0 || minute > 59) return null

        let consumed = offset + hmMatch[0].length
        let period: DayPeriod | 'am' | 'pm' | null = hmMatch[3]
            ? (hmMatch[3].toLowerCase() as 'am' | 'pm')
            : null

        if (!period) {
            const periodAfter = str
                .slice(consumed)
                .match(
                    /^\s+(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m)(?=\s|[,;]|:(?!\d)|$)/i
                )
            if (periodAfter) {
                period = PERIOD_ALIASES[periodAfter[1].toLowerCase()]
                consumed += periodAfter[0].length
            }
        }

        const hour = applyPeriodToHour(rawHour, period ?? periodHint)
        if (hour === null) return null

        consumed += consumeOptionalTimezone(str.slice(consumed))
        return {
            time: { hour, minute, explicit: true },
            consumed,
        }
    }

    // Pattern 3: Hour-only with am/pm (e.g. "10am", "2 pm")
    const ampmMatch = rest.match(
        new RegExp(`^(\\d{1,2})\\s*(am|pm)${TOKEN_END}`, 'i')
    )
    if (ampmMatch) {
        const rawHour = Number.parseInt(ampmMatch[1], 10)
        const period = ampmMatch[2].toLowerCase() as 'am' | 'pm'
        const hour = applyPeriodToHour(rawHour, period)
        if (hour === null) return null

        let consumed = offset + ampmMatch[0].length
        consumed += consumeOptionalTimezone(str.slice(consumed))
        return {
            time: { hour, minute: 0, explicit: true },
            consumed,
        }
    }

    // Pattern 4: Hour-only with prefix ("jam 10", "jam 8 pagi") OR bare hour + period ("8 pagi", "5 sore")
    const hourOnlyMatch = rest.match(new RegExp(`^(\\d{1,2})${TOKEN_END}`))
    if (hourOnlyMatch) {
        const rawHour = Number.parseInt(hourOnlyMatch[1], 10)
        let consumed = offset + hourOnlyMatch[0].length
        let period: DayPeriod | null = null

        const periodAfter = str
            .slice(consumed)
            .match(
                /^\s+(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m)(?=\s|[,;]|:(?!\d)|$)/i
            )
        if (periodAfter) {
            period = PERIOD_ALIASES[periodAfter[1].toLowerCase()]
            consumed += periodAfter[0].length
        }

        if (!hasPrefix && !period) {
            return null
        }

        const hour = applyPeriodToHour(rawHour, period ?? periodHint)
        if (hour === null) return null

        consumed += consumeOptionalTimezone(str.slice(consumed))
        return {
            time: { hour, minute: 0, explicit: true },
            consumed,
        }
    }

    return null
}

/**
 * Parse day list / range after "tiap" / "setiap" / "every".
 */
const matchRecurringDays = (
    str: string
): { days: number[]; consumed: number } | null => {
    let pos = 0
    const hariPrefix = str.match(/^hari\s+/i)
    if (hariPrefix) {
        pos += hariPrefix[0].length
    }

    const firstMatch = str.slice(pos).match(/^([a-z']+)/i)
    if (!firstMatch) return null

    const firstWord = firstMatch[1].toLowerCase()
    const firstDay = ALL_DAY_MAP[firstWord]
    if (firstDay === undefined) return null

    if (FULL_DAY_MAP[firstWord] === undefined) {
        const afterFirst = str.slice(pos + firstMatch[0].length)
        const validShortContinuation =
            /^(?:\s*,|\s*[-–—]|\s+(?:dan|&|and|sampai|s\/d|sd|jam|pukul|pkl?\.?|\d{1,2}[:.]\d{2}))/i.test(
                afterFirst
            )
        if (!validShortContinuation) return null
    }

    pos += firstMatch[0].length
    const days = new Set<number>([firstDay])
    let lastDay = firstDay

    while (pos < str.length) {
        const rest = str.slice(pos)

        // Day range: "- jumat", "sampai jumat", "s/d jumat", "sd jumat", "hingga jumat", "to friday"
        const rangeMatch = rest.match(
            new RegExp(
                `^(?:\\s*(?:-|–|—)\\s*|\\s+(?:sampai(?:\\s+dengan)?|s\\/d|sd|hingga|to)\\s+)([a-z']+)${TOKEN_END}`,
                'i'
            )
        )
        if (rangeMatch) {
            const endDay = ALL_DAY_MAP[rangeMatch[1].toLowerCase()]
            if (endDay !== undefined) {
                for (const d of expandDayRange(lastDay, endDay)) {
                    days.add(d)
                }
                lastDay = endDay
                pos += rangeMatch[0].length
                continue
            }
        }

        // Explicit list separator: ", rabu", ", dan rabu", "dan rabu", "& rabu", "and wednesday"
        const sepMatch = rest.match(
            new RegExp(
                `^(?:\\s*,\\s*(?:(?:dan|&|and)\\s+)?|\\s+(?:dan|&|and)\\s+)([a-z']+)${TOKEN_END}`,
                'i'
            )
        )
        if (sepMatch) {
            const nextDay = ALL_DAY_MAP[sepMatch[1].toLowerCase()]
            if (nextDay !== undefined) {
                days.add(nextDay)
                lastDay = nextDay
                pos += sepMatch[0].length
                continue
            }
        }

        // Bare space separator: only allow FULL day names to avoid eating words like "min"
        const spaceMatch = rest.match(
            new RegExp(`^\\s+([a-z']+)${TOKEN_END}`, 'i')
        )
        if (spaceMatch) {
            const nextDay = FULL_DAY_MAP[spaceMatch[1].toLowerCase()]
            if (nextDay !== undefined) {
                days.add(nextDay)
                lastDay = nextDay
                pos += spaceMatch[0].length
                continue
            }
        }

        break
    }

    return {
        days: [...days].sort((a, b) => a - b),
        consumed: pos,
    }
}

interface ParsedRecurringSpec {
    repeatType: Exclude<RepeatType, 'none'>
    repeatInterval: number
    repeatDays: number[] | null
    dayOfMonth?: number
    periodHint: DayPeriod | null
    consumed: number
}

const matchRecurringPrefix = (str: string): ParsedRecurringSpec | null => {
    const kwMatch = str.match(/^(?:setiap|tiap|every)\s+/i)
    if (!kwMatch) return null

    const baseOffset = kwMatch[0].length
    const rest = str.slice(baseOffset)

    const consumeSekali = (s: string): number => {
        const m = s.match(new RegExp(`^\\s+sekali${TOKEN_END}`, 'i'))
        return m ? m[0].length : 0
    }

    // 1. Workdays: "hari kerja", "weekday(s)"
    const workdayMatch = rest.match(
        new RegExp(`^(?:hari\\s+kerja|weekdays?)${TOKEN_END}`, 'i')
    )
    if (workdayMatch) {
        return {
            repeatType: 'custom_days',
            repeatInterval: 1,
            repeatDays: [...WORKDAYS],
            periodHint: null,
            consumed: baseOffset + workdayMatch[0].length,
        }
    }

    // 2. Weekend: "akhir pekan", "weekend(s)"
    const weekendMatch = rest.match(
        new RegExp(`^(?:akhir\\s+pekan|weekends?)${TOKEN_END}`, 'i')
    )
    if (weekendMatch) {
        return {
            repeatType: 'custom_days',
            repeatInterval: 1,
            repeatDays: [...WEEKEND_DAYS],
            periodHint: null,
            consumed: baseOffset + weekendMatch[0].length,
        }
    }

    // 3. Interval: "<N> hari/minggu/pekan/bulan"
    const intervalMatch = rest.match(
        new RegExp(
            `^(\\d+)\\s+(hari|days?|minggu|pekan|weeks?|bulan|months?)${TOKEN_END}`,
            'i'
        )
    )
    if (intervalMatch) {
        const interval = Number.parseInt(intervalMatch[1], 10)
        if (interval < 1) return null
        const unit = intervalMatch[2].toLowerCase()
        let repeatType: 'daily' | 'weekly' | 'monthly'
        if (unit.startsWith('hari') || unit.startsWith('day')) {
            repeatType = 'daily'
        } else if (
            unit.startsWith('minggu') ||
            unit.startsWith('pekan') ||
            unit.startsWith('week')
        ) {
            repeatType = 'weekly'
        } else {
            repeatType = 'monthly'
        }
        let consumed = baseOffset + intervalMatch[0].length
        consumed += consumeSekali(str.slice(consumed))
        return {
            repeatType,
            repeatInterval: interval,
            repeatDays: null,
            periodHint: null,
            consumed,
        }
    }

    // 4. Monthly specific date: "(bulan )?tanggal/tgl <D>"
    const monthlyDateMatch = rest.match(
        new RegExp(
            `^(?:(?:bulan|monthly|month)\\s+)?(?:tanggal|tgl\\.?)\\s+(\\d{1,2})${TOKEN_END}`,
            'i'
        )
    )
    if (monthlyDateMatch) {
        const dayOfMonth = Number.parseInt(monthlyDateMatch[1], 10)
        if (dayOfMonth < 1 || dayOfMonth > 31) return null
        return {
            repeatType: 'monthly',
            repeatInterval: 1,
            repeatDays: null,
            dayOfMonth,
            periodHint: null,
            consumed: baseOffset + monthlyDateMatch[0].length,
        }
    }

    // 5. Day names / ranges (check before "hari" so "tiap hari senin" matches Monday, not daily)
    const daysMatch = matchRecurringDays(rest)
    if (daysMatch) {
        return {
            repeatType: 'custom_days',
            repeatInterval: 1,
            repeatDays: daysMatch.days,
            periodHint: null,
            consumed: baseOffset + daysMatch.consumed,
        }
    }

    // 6. Daily / Weekly / Monthly keywords
    const unitMatch = rest.match(
        new RegExp(
            `^(hari|harian|daily|day|pekan|mingguan|weekly|week|bulan|bulanan|monthly|month)${TOKEN_END}`,
            'i'
        )
    )
    if (unitMatch) {
        const unit = unitMatch[1].toLowerCase()
        let repeatType: 'daily' | 'weekly' | 'monthly'
        if (
            unit === 'hari' ||
            unit === 'harian' ||
            unit === 'daily' ||
            unit === 'day'
        ) {
            repeatType = 'daily'
        } else if (
            unit === 'pekan' ||
            unit === 'mingguan' ||
            unit === 'weekly' ||
            unit === 'week'
        ) {
            repeatType = 'weekly'
        } else {
            repeatType = 'monthly'
        }
        let consumed = baseOffset + unitMatch[0].length
        consumed += consumeSekali(str.slice(consumed))
        return {
            repeatType,
            repeatInterval: 1,
            repeatDays: null,
            periodHint: null,
            consumed,
        }
    }

    // 7. Time-of-day recurring: "tiap pagi", "tiap malam", "tiap sore", "tiap siang", "tiap subuh"
    const periodMatch = matchPeriodWord(rest)
    if (periodMatch) {
        return {
            repeatType: 'daily',
            repeatInterval: 1,
            repeatDays: null,
            periodHint: periodMatch.period,
            consumed: baseOffset + periodMatch.consumed,
        }
    }

    return null
}

interface ParsedDuration {
    mode: 'subday' | 'days' | 'months'
    minutes?: number
    days?: number
    months?: number
    consumed: number
}

const matchRelativeDuration = (str: string): ParsedDuration | null => {
    const prefixMatch = str.match(/^(?:dalam|in)\s+/i)
    const hasPrefix = Boolean(prefixMatch)
    let pos = prefixMatch ? prefixMatch[0].length : 0

    // "setengah jam (lagi)"
    const halfHourMatch = str
        .slice(pos)
        .match(
            new RegExp(
                `^(?:setengah|stgh\\.?)\\s+jam(?:\\s+lagi)?${TOKEN_END}`,
                'i'
            )
        )
    if (halfHourMatch) {
        const hasLagi = /\blagi$/i.test(halfHourMatch[0])
        if (hasPrefix || hasLagi) {
            return {
                mode: 'subday',
                minutes: 30,
                consumed: pos + halfHourMatch[0].length,
            }
        }
    }

    // Compound subday: "<H> jam <M> menit (lagi)"
    const compoundMatch = str
        .slice(pos)
        .match(
            new RegExp(
                `^(\\d+)\\s+(?:jam|hours?|hrs?|h)\\s+(?:(?:dan\\s+)?(\\d+)\\s+(?:menit|mnt|minutes?|mins?|m))(?:\\s+lagi)?${TOKEN_END}`,
                'i'
            )
        )
    if (compoundMatch) {
        const hours = Number.parseInt(compoundMatch[1], 10)
        const mins = Number.parseInt(compoundMatch[2], 10)
        const total = hours * 60 + mins
        if (total <= 0) return null
        const hasLagi = /\blagi$/i.test(compoundMatch[0])
        if (hasPrefix || hasLagi) {
            return {
                mode: 'subday',
                minutes: total,
                consumed: pos + compoundMatch[0].length,
            }
        }
    }

    // Single duration: "<N> menit/jam/hari/minggu/pekan/bulan (lagi)"
    const singleMatch = str
        .slice(pos)
        .match(
            new RegExp(
                `^(\\d+(?:[.,]\\d+)?)\\s+(menit|mnt|minutes?|mins?|jam|hours?|hrs?|hari|days?|minggu|pekan|weeks?|bulan|months?)(?:\\s+lagi)?${TOKEN_END}`,
                'i'
            )
        )
    if (!singleMatch) return null

    const hasLagi = /\blagi$/i.test(singleMatch[0])
    if (!hasPrefix && !hasLagi) return null

    const value = Number.parseFloat(singleMatch[1].replace(',', '.'))
    if (Number.isNaN(value) || value <= 0) return null

    const unit = singleMatch[2].toLowerCase()
    pos += singleMatch[0].length

    if (unit.startsWith('menit') || unit === 'mnt' || unit.startsWith('min')) {
        return {
            mode: 'subday',
            minutes: Math.round(value),
            consumed: pos,
        }
    }
    if (unit === 'jam' || unit.startsWith('hour') || unit.startsWith('hr')) {
        return {
            mode: 'subday',
            minutes: Math.round(value * 60),
            consumed: pos,
        }
    }
    if (unit === 'hari' || unit.startsWith('day')) {
        if (!Number.isInteger(value)) return null
        return {
            mode: 'days',
            days: value,
            consumed: pos,
        }
    }
    if (unit === 'minggu' || unit === 'pekan' || unit.startsWith('week')) {
        if (!Number.isInteger(value)) return null
        return {
            mode: 'days',
            days: value * 7,
            consumed: pos,
        }
    }
    if (unit === 'bulan' || unit.startsWith('month')) {
        if (!Number.isInteger(value)) return null
        return {
            mode: 'months',
            months: value,
            consumed: pos,
        }
    }

    return null
}

interface ParsedDateSpec {
    kind: 'absolute' | 'relative_day' | 'weekday' | 'day_of_month' | 'next_month'
    year?: number
    month?: number
    day?: number
    hasExplicitYear?: boolean
    dayOffset?: number
    targetWeekday?: number
    weekdayNextWeek?: boolean
    periodHint: DayPeriod | null
    consumed: number
}

const matchDatePrefix = (str: string): ParsedDateSpec | null => {
    // 1. ISO date: YYYY-MM-DD
    const isoMatch = str.match(
        new RegExp(`^(\\d{4})-(\\d{2})-(\\d{2})${TOKEN_END}`)
    )
    if (isoMatch) {
        const year = Number.parseInt(isoMatch[1], 10)
        const month = Number.parseInt(isoMatch[2], 10)
        const day = Number.parseInt(isoMatch[3], 10)
        if (!isValidCalendarDate(year, month, day)) return null
        return {
            kind: 'absolute',
            year,
            month,
            day,
            hasExplicitYear: true,
            periodHint: null,
            consumed: isoMatch[0].length,
        }
    }

    // 2. Numeric date: DD/MM/YYYY or DD-MM-YYYY
    const dmyFullMatch = str.match(
        new RegExp(
            `^(?:(?:tanggal|tgl\\.?)\\s+)?(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})${TOKEN_END}`,
            'i'
        )
    )
    if (dmyFullMatch) {
        const day = Number.parseInt(dmyFullMatch[1], 10)
        const month = Number.parseInt(dmyFullMatch[2], 10)
        const year = Number.parseInt(dmyFullMatch[3], 10)
        if (!isValidCalendarDate(year, month, day)) return null
        return {
            kind: 'absolute',
            year,
            month,
            day,
            hasExplicitYear: true,
            periodHint: null,
            consumed: dmyFullMatch[0].length,
        }
    }

    // 3. Numeric date without year: DD/MM or DD-MM
    const dmyShortMatch = str.match(
        new RegExp(
            `^(?:(?:tanggal|tgl\\.?)\\s+)?(\\d{1,2})[/-](\\d{1,2})${TOKEN_END}`,
            'i'
        )
    )
    if (dmyShortMatch) {
        const day = Number.parseInt(dmyShortMatch[1], 10)
        const month = Number.parseInt(dmyShortMatch[2], 10)
        if (month < 1 || month > 12 || day < 1 || day > 31) return null
        return {
            kind: 'absolute',
            month,
            day,
            hasExplicitYear: false,
            periodHint: null,
            consumed: dmyShortMatch[0].length,
        }
    }

    // 4. Human date: (tanggal/tgl)? DD <Month> [YYYY]
    const dMonthYMatch = str.match(
        new RegExp(
            `^(?:(?:tanggal|tgl\\.?)\\s+)?(\\d{1,2})\\s+([a-z]+)(?:\\s+(\\d{4}))?${TOKEN_END}`,
            'i'
        )
    )
    if (dMonthYMatch) {
        const month = MONTH_MAP[dMonthYMatch[2].toLowerCase()]
        if (month !== undefined) {
            const day = Number.parseInt(dMonthYMatch[1], 10)
            const year = dMonthYMatch[3]
                ? Number.parseInt(dMonthYMatch[3], 10)
                : undefined
            if (year !== undefined) {
                if (!isValidCalendarDate(year, month, day)) return null
            } else if (day < 1 || day > 31) {
                return null
            }
            return {
                kind: 'absolute',
                year,
                month,
                day,
                hasExplicitYear: year !== undefined,
                periodHint: null,
                consumed: dMonthYMatch[0].length,
            }
        }
    }

    // 5. Month-first human date: <Month> DD[,] [YYYY]
    const monthDYMatch = str.match(
        new RegExp(
            `^([a-z]+)\\s+(\\d{1,2})(?:\\s*,?\\s*(\\d{4}))?${TOKEN_END}`,
            'i'
        )
    )
    if (monthDYMatch) {
        const month = MONTH_MAP[monthDYMatch[1].toLowerCase()]
        if (month !== undefined) {
            const day = Number.parseInt(monthDYMatch[2], 10)
            const year = monthDYMatch[3]
                ? Number.parseInt(monthDYMatch[3], 10)
                : undefined
            if (year !== undefined) {
                if (!isValidCalendarDate(year, month, day)) return null
            } else if (day < 1 || day > 31) {
                return null
            }
            return {
                kind: 'absolute',
                year,
                month,
                day,
                hasExplicitYear: year !== undefined,
                periodHint: null,
                consumed: monthDYMatch[0].length,
            }
        }
    }

    // 6. Day of month only: "tanggal 25", "tgl 1"
    const tglOnlyMatch = str.match(
        new RegExp(`^(?:tanggal|tgl\\.?)\\s+(\\d{1,2})${TOKEN_END}`, 'i')
    )
    if (tglOnlyMatch) {
        const day = Number.parseInt(tglOnlyMatch[1], 10)
        if (day < 1 || day > 31) return null
        return {
            kind: 'day_of_month',
            day,
            periodHint: null,
            consumed: tglOnlyMatch[0].length,
        }
    }

    // 7. Period + "ini" or "nanti" + period
    const periodIniMatch = str.match(
        new RegExp(
            `^(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m)\\s+ini${TOKEN_END}`,
            'i'
        )
    )
    if (periodIniMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 0,
            periodHint: PERIOD_ALIASES[periodIniMatch[1].toLowerCase()],
            consumed: periodIniMatch[0].length,
        }
    }

    const nantiPeriodMatch = str.match(
        new RegExp(
            `^nanti\\s+(subuh|pagi|siang|sore|petang|magh?rib|mal[ae]m)${TOKEN_END}`,
            'i'
        )
    )
    if (nantiPeriodMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 0,
            periodHint: PERIOD_ALIASES[nantiPeriodMatch[1].toLowerCase()],
            consumed: nantiPeriodMatch[0].length,
        }
    }

    const nantiBeforeTimeMatch = str.match(
        /^nanti(?=\s+(?:jam|pukul|pkl?\.?|at|@|\d{1,2}[:.]\d{2}))/i
    )
    if (nantiBeforeTimeMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 0,
            periodHint: null,
            consumed: nantiBeforeTimeMatch[0].length,
        }
    }

    // 8. Relative day words
    const hariIniMatch = str.match(
        new RegExp(`^(?:hari\\s+ini|today)${TOKEN_END}`, 'i')
    )
    if (hariIniMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 0,
            periodHint: null,
            consumed: hariIniMatch[0].length,
        }
    }

    const besokMatch = str.match(
        new RegExp(`^(?:besok|bsk|tomorrow)${TOKEN_END}`, 'i')
    )
    if (besokMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 1,
            periodHint: null,
            consumed: besokMatch[0].length,
        }
    }

    const lusaMatch = str.match(new RegExp(`^lusa${TOKEN_END}`, 'i'))
    if (lusaMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 2,
            periodHint: null,
            consumed: lusaMatch[0].length,
        }
    }

    const nextWeekMatch = str.match(
        new RegExp(`^(?:(?:minggu|pekan)\\s+depan|next\\s+week)${TOKEN_END}`, 'i')
    )
    if (nextWeekMatch) {
        return {
            kind: 'relative_day',
            dayOffset: 7,
            periodHint: null,
            consumed: nextWeekMatch[0].length,
        }
    }

    const nextMonthMatch = str.match(
        new RegExp(`^(?:bulan\\s+depan|next\\s+month)${TOKEN_END}`, 'i')
    )
    if (nextMonthMatch) {
        return {
            kind: 'next_month',
            periodHint: null,
            consumed: nextMonthMatch[0].length,
        }
    }

    // 9. Weekday reference: "(hari )?<day>( (minggu |pekan )?depan| ini)?" or "next <day>"
    const nextEnDayMatch = str.match(
        new RegExp(`^next\\s+([a-z']+)${TOKEN_END}`, 'i')
    )
    if (nextEnDayMatch) {
        const target = FULL_DAY_MAP[nextEnDayMatch[1].toLowerCase()]
        if (target !== undefined) {
            return {
                kind: 'weekday',
                targetWeekday: target,
                weekdayNextWeek: true,
                periodHint: null,
                consumed: nextEnDayMatch[0].length,
            }
        }
    }

    const weekdayMatch = str.match(
        new RegExp(
            `^(?:hari\\s+)?([a-z']+)(?:\\s+(?:(?:minggu|pekan)\\s+)?(depan|ini))?${TOKEN_END}`,
            'i'
        )
    )
    if (weekdayMatch) {
        const target = FULL_DAY_MAP[weekdayMatch[1].toLowerCase()]
        if (target !== undefined) {
            const modifier = weekdayMatch[2]?.toLowerCase()
            return {
                kind: 'weekday',
                targetWeekday: target,
                weekdayNextWeek: modifier === 'depan',
                periodHint: null,
                consumed: weekdayMatch[0].length,
            }
        }
    }

    return null
}

/**
 * After parsing a date/recurring/duration prefix, optionally parse:
 *  - a period word across spaces (e.g. "besok pagi", "tiap hari kerja sore")
 *  - an explicit time across spaces OR a comma (e.g. "besok jam 10", "besok, jam 10", "besok sore jam 5")
 */
const consumeOptionalTimeAfterPrefix = (
    str: string,
    initialPeriodHint: DayPeriod | null
): {
    time: ParsedTime | null
    periodHint: DayPeriod | null
    consumed: number
    invalidTime?: boolean
} => {
    let pos = 0
    let periodHint = initialPeriodHint

    // Optional period word directly after date/recurring across spaces (not across comma)
    const spaceMatch = str.match(/^\s+/)
    if (spaceMatch) {
        const afterSpace = str.slice(spaceMatch[0].length)
        const periodMatch = matchPeriodWord(afterSpace)
        if (periodMatch) {
            periodHint = periodMatch.period
            pos = spaceMatch[0].length + periodMatch.consumed
        }
    }

    // Optional explicit time across spaces or comma
    const sepBeforeTime = str.slice(pos).match(/^(?:\s*,\s*|\s+)/)
    if (sepBeforeTime) {
        const timeOffset = pos + sepBeforeTime[0].length
        const timeCandidate = str.slice(timeOffset)
        const timeMatch = matchExplicitTime(timeCandidate, periodHint)
        if (timeMatch) {
            return {
                time: timeMatch.time,
                periodHint,
                consumed: timeOffset + timeMatch.consumed,
            }
        }
        if (looksLikeTimeAttempt(timeCandidate)) {
            return {
                time: null,
                periodHint,
                consumed: pos,
                invalidTime: true,
            }
        }
    }

    return {
        time: null,
        periodHint,
        consumed: pos,
    }
}

const resolveTime = (
    time: ParsedTime | null,
    periodHint: DayPeriod | null
): [number, number] => {
    if (time) return [time.hour, time.minute]
    if (periodHint) return PERIOD_DEFAULTS[periodHint]
    return [DEFAULT_HOUR, DEFAULT_MINUTE]
}

const extractMessage = (tail: string, fallbackMessage: string = ''): string => {
    const inline = tail.replace(/^[ \t]*(?:[,;:\-–—][ \t]*)?/, '').trim()
    return inline || fallbackMessage
}

const resolveDateSpec = (
    spec: ParsedDateSpec,
    hour: number,
    minute: number,
    now: Date
): { date: Date } | { error: ParseReminderError } => {
    switch (spec.kind) {
        case 'absolute': {
            if (spec.hasExplicitYear && spec.year !== undefined) {
                const candidate = new Date(
                    spec.year,
                    spec.month! - 1,
                    spec.day!,
                    hour,
                    minute,
                    0,
                    0
                )
                if (candidate <= now) return { error: 'past_date' }
                return { date: candidate }
            }

            const currentYear = now.getFullYear()
            if (isValidCalendarDate(currentYear, spec.month!, spec.day!)) {
                const candidate = new Date(
                    currentYear,
                    spec.month! - 1,
                    spec.day!,
                    hour,
                    minute,
                    0,
                    0
                )
                if (candidate > now) return { date: candidate }
            }
            const nextYear = currentYear + 1
            if (isValidCalendarDate(nextYear, spec.month!, spec.day!)) {
                return {
                    date: new Date(
                        nextYear,
                        spec.month! - 1,
                        spec.day!,
                        hour,
                        minute,
                        0,
                        0
                    ),
                }
            }
            // Leap day (Feb 29): find next leap year
            for (let y = nextYear + 1; y <= nextYear + 4; y++) {
                if (isValidCalendarDate(y, spec.month!, spec.day!)) {
                    return {
                        date: new Date(
                            y,
                            spec.month! - 1,
                            spec.day!,
                            hour,
                            minute,
                            0,
                            0
                        ),
                    }
                }
            }
            return { error: 'invalid_format' }
        }

        case 'day_of_month': {
            let candidate = buildClampedMonthlyDate(
                now.getFullYear(),
                now.getMonth(),
                spec.day!,
                hour,
                minute
            )
            if (candidate <= now) {
                candidate = buildClampedMonthlyDate(
                    now.getFullYear(),
                    now.getMonth() + 1,
                    spec.day!,
                    hour,
                    minute
                )
            }
            return { date: candidate }
        }

        case 'relative_day': {
            const candidate = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate() + (spec.dayOffset ?? 0),
                hour,
                minute,
                0,
                0
            )
            if (candidate <= now) return { error: 'past_date' }
            return { date: candidate }
        }

        case 'next_month': {
            const candidate = buildClampedMonthlyDate(
                now.getFullYear(),
                now.getMonth() + 1,
                now.getDate(),
                hour,
                minute
            )
            return { date: candidate }
        }

        case 'weekday': {
            const todayDay = now.getDay()
            const targetDay = spec.targetWeekday!
            let delta: number
            if (spec.weekdayNextWeek) {
                const todayMon = (todayDay + 6) % 7
                const targetMon = (targetDay + 6) % 7
                delta = 7 - todayMon + targetMon
            } else {
                delta = (targetDay - todayDay + 7) % 7
            }

            const candidate = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate() + delta,
                hour,
                minute,
                0,
                0
            )

            if (candidate <= now) {
                candidate.setDate(candidate.getDate() + 7)
            }
            return { date: candidate }
        }
    }
}

const computeRecurringNextRun = (
    recurring: ParsedRecurringSpec,
    hour: number,
    minute: number,
    now: Date
): Date => {
    if (recurring.dayOfMonth !== undefined) {
        let nextRunAt = buildClampedMonthlyDate(
            now.getFullYear(),
            now.getMonth(),
            recurring.dayOfMonth,
            hour,
            minute
        )
        if (nextRunAt <= now) {
            nextRunAt = buildClampedMonthlyDate(
                now.getFullYear(),
                now.getMonth() + recurring.repeatInterval,
                recurring.dayOfMonth,
                hour,
                minute
            )
        }
        return nextRunAt
    }

    let nextRunAt = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        hour,
        minute,
        0,
        0
    )
    if (
        recurring.repeatType === 'custom_days' &&
        recurring.repeatDays &&
        recurring.repeatDays.length > 0
    ) {
        nextRunAt = calculateNextCustomDay(nextRunAt, recurring.repeatDays, now)
    } else if (nextRunAt <= now) {
        nextRunAt.setDate(nextRunAt.getDate() + 1)
    }
    return nextRunAt
}

const parsePrefixSchedule = (
    input: string,
    now: Date,
    fallbackMessage: string = ''
): ParseReminderResult | null => {
    // 1. Recurring schedule: "tiap ...", "setiap ...", "every ..."
    const recurring = matchRecurringPrefix(input)
    if (recurring) {
        const after = consumeOptionalTimeAfterPrefix(
            input.slice(recurring.consumed),
            recurring.periodHint
        )
        if (after.invalidTime) return { ok: false, error: 'invalid_format' }

        const totalConsumed = recurring.consumed + after.consumed
        const message = extractMessage(
            input.slice(totalConsumed),
            fallbackMessage
        )
        if (!message) return { ok: false, error: 'invalid_format' }

        const [hour, minute] = resolveTime(after.time, after.periodHint)
        const nextRunAt = computeRecurringNextRun(recurring, hour, minute, now)

        return {
            ok: true,
            data: {
                nextRunAt,
                repeatType: recurring.repeatType,
                repeatInterval: recurring.repeatInterval,
                repeatDays: recurring.repeatDays,
                message,
            },
        }
    }

    // 2. Relative duration: "10 menit lagi", "dalam 2 jam", "3 hari lagi jam 10"
    const duration = matchRelativeDuration(input)
    if (duration) {
        if (duration.mode === 'subday') {
            const message = extractMessage(
                input.slice(duration.consumed),
                fallbackMessage
            )
            if (!message) return { ok: false, error: 'invalid_format' }

            const nextRunAt = new Date(
                now.getTime() + (duration.minutes ?? 0) * 60_000
            )
            return {
                ok: true,
                data: {
                    nextRunAt,
                    repeatType: 'none',
                    repeatInterval: 1,
                    repeatDays: null,
                    message,
                },
            }
        }

        const after = consumeOptionalTimeAfterPrefix(
            input.slice(duration.consumed),
            null
        )
        if (after.invalidTime) return { ok: false, error: 'invalid_format' }

        const message = extractMessage(
            input.slice(duration.consumed + after.consumed),
            fallbackMessage
        )
        if (!message) return { ok: false, error: 'invalid_format' }

        const [hour, minute] = resolveTime(after.time, after.periodHint)
        const nextRunAt =
            duration.mode === 'days'
                ? new Date(
                      now.getFullYear(),
                      now.getMonth(),
                      now.getDate() + (duration.days ?? 0),
                      hour,
                      minute,
                      0,
                      0
                  )
                : buildClampedMonthlyDate(
                      now.getFullYear(),
                      now.getMonth() + (duration.months ?? 0),
                      now.getDate(),
                      hour,
                      minute
                  )

        return {
            ok: true,
            data: {
                nextRunAt,
                repeatType: 'none',
                repeatInterval: 1,
                repeatDays: null,
                message,
            },
        }
    }

    // 3. Date-first schedule: "10 des 2026 jam 10:00 ...", "besok jam 10, ...", "2026-12-31 14:30 ..."
    const dateSpec = matchDatePrefix(input)
    if (dateSpec) {
        const after = consumeOptionalTimeAfterPrefix(
            input.slice(dateSpec.consumed),
            dateSpec.periodHint
        )
        if (after.invalidTime) return { ok: false, error: 'invalid_format' }

        const message = extractMessage(
            input.slice(dateSpec.consumed + after.consumed),
            fallbackMessage
        )
        if (!message) return { ok: false, error: 'invalid_format' }

        const [hour, minute] = resolveTime(after.time, after.periodHint)
        const resolved = resolveDateSpec(dateSpec, hour, minute, now)
        if ('error' in resolved) {
            return { ok: false, error: resolved.error }
        }

        return {
            ok: true,
            data: {
                nextRunAt: resolved.date,
                repeatType: 'none',
                repeatInterval: 1,
                repeatDays: null,
                message,
            },
        }
    }

    // 4. Time-first schedule: "14:30 ...", "jam 10 ...", "jam 9 tiap hari kerja, ...", "jam 10 besok, ..."
    const leadingTime = matchExplicitTime(input, null)
    if (leadingTime) {
        const afterSpace = input.slice(leadingTime.consumed).match(/^\s+/)
        if (afterSpace) {
            const nextOffset = leadingTime.consumed + afterSpace[0].length
            const nextSlice = input.slice(nextOffset)

            // Time followed by recurring: "jam 9 tiap hari kerja, ..."
            const trailingRecurring = matchRecurringPrefix(nextSlice)
            if (trailingRecurring) {
                const message = extractMessage(
                    nextSlice.slice(trailingRecurring.consumed),
                    fallbackMessage
                )
                if (!message) return { ok: false, error: 'invalid_format' }

                const nextRunAt = computeRecurringNextRun(
                    trailingRecurring,
                    leadingTime.time.hour,
                    leadingTime.time.minute,
                    now
                )

                return {
                    ok: true,
                    data: {
                        nextRunAt,
                        repeatType: trailingRecurring.repeatType,
                        repeatInterval: trailingRecurring.repeatInterval,
                        repeatDays: trailingRecurring.repeatDays,
                        message,
                    },
                }
            }

            // Time followed by date: "jam 10 besok, ...", "10:00 10 des 2026, ..."
            const trailingDate = matchDatePrefix(nextSlice)
            if (trailingDate) {
                const message = extractMessage(
                    nextSlice.slice(trailingDate.consumed),
                    fallbackMessage
                )
                if (!message) return { ok: false, error: 'invalid_format' }

                const resolved = resolveDateSpec(
                    trailingDate,
                    leadingTime.time.hour,
                    leadingTime.time.minute,
                    now
                )
                if ('error' in resolved) {
                    return { ok: false, error: resolved.error }
                }

                return {
                    ok: true,
                    data: {
                        nextRunAt: resolved.date,
                        repeatType: 'none',
                        repeatInterval: 1,
                        repeatDays: null,
                        message,
                    },
                }
            }
        }

        // Plain time-only reminder: today, or tomorrow if already passed
        const message = extractMessage(
            input.slice(leadingTime.consumed),
            fallbackMessage
        )
        if (!message) return { ok: false, error: 'invalid_format' }

        const nextRunAt = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
            leadingTime.time.hour,
            leadingTime.time.minute,
            0,
            0
        )
        if (nextRunAt <= now) {
            nextRunAt.setDate(nextRunAt.getDate() + 1)
        }

        return {
            ok: true,
            data: {
                nextRunAt,
                repeatType: 'none',
                repeatInterval: 1,
                repeatDays: null,
                message,
            },
        }
    }

    if (looksLikeTimeAttempt(input)) {
        return { ok: false, error: 'invalid_format' }
    }

    return null
}

const TRAILING_PLACEHOLDER = '__REMINDER_PLACEHOLDER__'

/**
 * Fallback for message-first input such as:
 *  - "rapat besok jam 10"
 *  - "isi absen, tiap hari kerja"
 *  - "angkat jemuran 15 menit lagi"
 *
 * Only accepts a split where the trailing segment is parsed in its entirety as a schedule.
 */
const parseTrailingSchedule = (
    input: string,
    now: Date
): ParseReminderResult | null => {
    const candidateStarts: number[] = []

    const lastComma = input.lastIndexOf(',')
    if (lastComma > 0 && lastComma < input.length - 1) {
        const afterComma = input.slice(lastComma + 1)
        const leadingWs = afterComma.match(/^\s*/)?.[0].length ?? 0
        candidateStarts.push(lastComma + 1 + leadingWs)
    }

    // Collect whitespace boundaries as potential schedule start points (earliest first)
    const wsRegex = /\s+/g
    let match: RegExpExecArray | null
    while ((match = wsRegex.exec(input)) !== null) {
        const idx = match.index + match[0].length
        if (idx > 0 && idx < input.length && !candidateStarts.includes(idx)) {
            candidateStarts.push(idx)
        }
    }

    for (const startIdx of candidateStarts) {
        const msgPart = input
            .slice(0, startIdx)
            .replace(/[\s,;:\-–—]+$/, '')
            .trim()
        const schedPart = input.slice(startIdx).trim()
        if (!msgPart || !schedPart) continue

        const probe = parsePrefixSchedule(
            `${schedPart}, ${TRAILING_PLACEHOLDER}`,
            now
        )
        if (!probe) continue
        if (!probe.ok) {
            if (probe.error === 'past_date') return probe
            continue
        }

        // Accept ONLY if the entire schedPart was consumed as schedule (message equals placeholder exactly)
        if (probe.data.message === TRAILING_PLACEHOLDER) {
            return {
                ok: true,
                data: {
                    ...probe.data,
                    message: msgPart,
                },
            }
        }
    }

    return null
}

/**
 * Parse reminder input supporting both structured formats and natural Indonesian/English text.
 *
 * Examples:
 *  - "tiap hari kerja, isi absen"
 *  - "10 des 2026 jam 10:00 waktunya makan siang"
 *  - "besok jam 10, rapat apa deh gitu"
 *  - "30 menit lagi, angkat jemuran"
 *  - "every senin,rabu,jumat 09:00 olahraga"
 *  - "2026-12-31 14:30 meeting"
 *  - "14:30 minum obat"
 */
export const parseReminderInput = (
    rawInput: string,
    now: Date = new Date(),
    fallbackMessage?: string | null
): ParseReminderResult => {
    const input = rawInput.trim()
    if (!input) {
        return { ok: false, error: 'invalid_format' }
    }

    const fallback = fallbackMessage?.trim() ?? ''

    const prefixResult = parsePrefixSchedule(input, now, fallback)
    if (prefixResult !== null) {
        return prefixResult
    }

    const trailingResult = parseTrailingSchedule(input, now)
    if (trailingResult !== null) {
        return trailingResult
    }

    return { ok: false, error: 'invalid_format' }
}
