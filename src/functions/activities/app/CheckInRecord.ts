import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dateKey } from './CheckInState'

// 同日再次提交可能返回 0 分且 isDuplicate=false。只保留每个账号最后一次已确认的日期。
export function checkInRecord(
    sessionPath: string,
    email: string | null,
    country: string,
    warn: (message: string) => void
) {
    const account = email?.trim().toLowerCase()
    if (!sessionPath || !account) return

    const day = dateKey(new Date(), country)
    if (!day) return
    const id = createHash('sha256').update(account).digest('hex')
    const file = resolve(sessionPath, 'daily-checkins.db')

    return {
        isConfirmed(): boolean {
            if (!existsSync(file)) return false
            try {
                using db = new DatabaseSync(file, { readOnly: true, timeout: 2000 })
                return !!db.prepare('SELECT 1 FROM checkins WHERE account = ? AND day = ?').get(id, day)
            } catch {
                warn('本地签到记录读取失败，继续按接口结果判断')
                return false
            }
        },
        confirm(): void {
            // 跨零点的响应不能替次日确认签到。
            if (dateKey(new Date(), country) !== day) return
            try {
                mkdirSync(sessionPath, { recursive: true, mode: 0o700 })
                using db = new DatabaseSync(file, { timeout: 2000 })
                db.exec('CREATE TABLE IF NOT EXISTS checkins (account TEXT PRIMARY KEY, day TEXT NOT NULL)')
                db.prepare(
                    'INSERT INTO checkins (account, day) VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET day = excluded.day'
                ).run(id, day)
            } catch {
                warn('本地签到记录保存失败，本次确认仍有效')
            }
        }
    }
}
